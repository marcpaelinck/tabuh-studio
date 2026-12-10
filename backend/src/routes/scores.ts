import { Response, Router } from 'express'
import { ResultSetHeader, RowDataPacket } from 'mysql2'
import { z } from 'zod'
import pool from '../db/pool'
import { AuthenticatedRequest, optionalAuth, requireAuth, requireRole } from '../middleware/auth'
import { validate } from '../middleware/validate'

const router = Router()

const scoreSchema = z.object({
    title: z.string().min(1).max(200),
    instrument_set: z.string().min(1),
    // The score's uuid is stored inside content; require it (and a valid format)
    // so a missing/invalid uuid is rejected before reaching the database.
    content: z.object({ uuid: z.uuid() }).catchall(z.unknown())
})
const scoreUpdateSchema = scoreSchema.partial()

// ── Public routes ─────────────────────────────────────────────

router.get('/', optionalAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
        // The owner's email is only revealed to editors/admins; everyone else sees the name only.
        const canSeeOwnerEmail = req.user?.role === 'editor' || req.user?.role === 'admin'
        console.log('Submitting query to DB')
        const [rows] = await pool.query<RowDataPacket[]>(
            `SELECT
         s.id,
         s.title,
         s.instrument_set,
         s.created_at,
         u.email AS owner_email,
         TRIM(CONCAT(u.first_name, ' ', u.last_name)) AS owner_name,
         s.uuid,
         JSON_UNQUOTE(JSON_EXTRACT(s.content, '$.notationversion')) AS notationversion,
         (SELECT JSON_ARRAYAGG(gs.group_id) FROM group_scores gs WHERE gs.score_id = s.id) AS \`groups\`
       FROM scores s
       JOIN users u ON u.id = s.owner_id
       ORDER BY s.created_at DESC`
        )
        // JSON_ARRAYAGG yields null when a score is in no group (and may arrive as a JSON string);
        // normalise to a number[].
        for (const r of rows) {
            r.groups = Array.isArray(r.groups) ? r.groups : typeof r.groups === 'string' ? JSON.parse(r.groups) : []
            if (!canSeeOwnerEmail) delete r.owner_email
        }
        console.log('content of score list:', rows ? rows : rows)
        res.json(rows)
    } catch (err) {
        console.error(err)
        res.status(500).json({ error: 'Server error' })
    }
})

// Scores are addressed by their uuid (the stable identity shared with the .tsv
// notation files and the score's JSON content), not by the numeric primary key.
router.get('/:uuid', optionalAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
        const canSeeOwnerEmail = req.user?.role === 'editor' || req.user?.role === 'admin'
        const [rows] = await pool.query<RowDataPacket[]>(
            `SELECT s.*, u.email AS owner_email
       FROM scores s
       JOIN users u ON u.id = s.owner_id
       WHERE s.uuid = ?`,
            [req.params.uuid]
        )
        if (!rows[0]) {
            res.status(404).json({ error: 'Score not found' })
            return
        }
        const record = rows[0]
        if (!canSeeOwnerEmail) delete record.owner_email
        // Temporary debug logging
        console.log('content type:', typeof record.content)
        console.log(
            'content value preview:',
            typeof record.content === 'string'
                ? record.content.substring(0, 50)
                : JSON.stringify(record.content).substring(0, 50)
        )

        // Parse content if mysql2 returned it as a string
        if (typeof record.content === 'string') {
            record.content = JSON.parse(record.content)
        }
        res.json(record)
    } catch (err) {
        console.error(err)
        res.status(500).json({ error: 'Server error' })
    }
})

// ── Editor routes ─────────────────────────────────────────────

router.post(
    '/',
    requireAuth,
    requireRole('editor'),
    validate(scoreSchema),
    async (req: AuthenticatedRequest, res: Response) => {
        try {
            const { title, instrument_set, content } = req.body
            // The score's uuid lives in content.uuid; mirror it into the dedicated column.
            const uuid = (content as Record<string, unknown>).uuid as string
            await pool.query<ResultSetHeader>(
                `INSERT INTO scores (owner_id, uuid, instrument_set, title, content)
         VALUES (?, ?, ?, ?, ?)`,
                [req.user!.id, uuid, instrument_set, title, JSON.stringify(content)]
            )
            const [rows] = await pool.query<RowDataPacket[]>('SELECT * FROM scores WHERE uuid = ?', [uuid])
            res.status(201).json(rows[0])
        } catch (err) {
            console.error(err)
            res.status(500).json({ error: 'Server error' })
        }
    }
)

router.patch(
    '/:uuid',
    requireAuth,
    requireRole('editor'),
    validate(scoreUpdateSchema.partial()),
    async (req: AuthenticatedRequest, res: Response) => {
        try {
            // Admins may edit any score. Otherwise verify ownership or explicit edit permission.
            if (req.user!.role !== 'admin') {
                const [check] = await pool.query<RowDataPacket[]>(
                    `SELECT 1 FROM scores s
         LEFT JOIN score_permissions sp
           ON sp.score_id = s.id AND sp.user_id = ? AND sp.can_edit = 1
         WHERE s.uuid = ?
           AND (s.owner_id = ? OR sp.user_id IS NOT NULL)`,
                    [req.user!.id, req.params.uuid, req.user!.id]
                )
                if (!check[0]) {
                    res.status(403).json({ error: 'Not allowed to edit this score' })
                    return
                }
            }

            const { title, instrument_set, content } = req.body
            // Keep the uuid column in sync with content.uuid when content is updated.
            const uuid = content ? ((content as Record<string, unknown>).uuid ?? null) : null
            await pool.query(
                `UPDATE scores
         SET title          = COALESCE(?, title),
             instrument_set = COALESCE(?, instrument_set),
             uuid           = COALESCE(?, uuid),
             content        = COALESCE(?, content)
         WHERE uuid = ?`,
                [title ?? null, instrument_set ?? null, uuid, content ? JSON.stringify(content) : null, req.params.uuid]
            )
            // Re-read by the (possibly updated) uuid so the response reflects the new value.
            const [rows] = await pool.query<RowDataPacket[]>('SELECT * FROM scores WHERE uuid = ?', [
                (uuid as string) ?? req.params.uuid
            ])
            const record = rows[0]
            console.log(JSON.stringify(record))
            if (typeof record.content === 'string') {
                record.content = JSON.parse(record.content)
            }
            res.json(record)
        } catch (err) {
            console.error(err)
            res.status(500).json({ error: 'Server error' })
        }
    }
)

router.delete('/:uuid', requireAuth, requireRole('editor'), async (req: AuthenticatedRequest, res: Response) => {
    try {
        const [check] = await pool.query<RowDataPacket[]>('SELECT 1 FROM scores WHERE uuid = ? AND owner_id = ?', [
            req.params.uuid,
            req.user!.id
        ])
        if (!check[0]) {
            res.status(403).json({ error: 'Only the owner can delete a score' })
            return
        }
        await pool.query('DELETE FROM scores WHERE uuid = ?', [req.params.uuid])
        res.status(204).send()
    } catch (err) {
        console.error(err)
        res.status(500).json({ error: 'Server error' })
    }
})

export default router
