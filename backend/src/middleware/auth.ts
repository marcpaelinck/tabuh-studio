import { NextFunction, Request, Response } from 'express'
import jwt from 'jsonwebtoken'

export interface AuthenticatedRequest extends Request {
    user?: { id: number; email: string; role: string }
}

export function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
    const token = req.cookies?.access_token

    if (!token) {
        res.status(401).json({ error: 'Not authenticated' })
        return
    }

    try {
        const payload = jwt.verify(token, process.env.JWT_SECRET!) as { id: number; email: string; role: string }
        req.user = payload
        next()
    } catch {
        res.status(401).json({ error: 'Invalid or expired token' })
    }
}

/**
 * Populates `req.user` when a valid token is present, but never rejects the
 * request. Use on otherwise-public routes that reveal extra fields to
 * authenticated users (e.g. owner email for editors/admins).
 */
export function optionalAuth(req: AuthenticatedRequest, _res: Response, next: NextFunction): void {
    const token = req.cookies?.access_token
    if (token) {
        try {
            req.user = jwt.verify(token, process.env.JWT_SECRET!) as { id: number; email: string; role: string }
        } catch {
            // Ignore an invalid/expired token — the route stays accessible, just without privileged fields.
        }
    }
    next()
}

export function requireRole(role: string) {
    return (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
        if (req.user?.role !== role && req.user?.role !== 'admin') {
            res.status(403).json({ error: 'Insufficient permissions' })
            return
        }
        next()
    }
}
