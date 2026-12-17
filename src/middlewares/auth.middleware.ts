import type { Request, Response, NextFunction } from 'express';
import { fromNodeHeaders } from 'better-auth/node';
import { auth } from '../lib/auth.ts';
import type { UserRole } from '../modules/user/user.model.ts';

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  storeId: string;
  isActive: boolean;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}

export const protect = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const session = await auth.api.getSession({
      headers: fromNodeHeaders(req.headers),
    });

    if (!session?.user) {
      res.status(401).json({ success: false, message: 'Unauthorized: Please log in' });
      return;
    }

    const sessionUser = session.user as Record<string, unknown>;
    const isActive = sessionUser.isActive !== false;

    if (!isActive) {
      res.status(403).json({
        success: false,
        message: 'Your account has been deactivated. Contact admin.',
      });
      return;
    }

    req.user = {
      id: session.user.id,
      name: session.user.name,
      email: session.user.email,
      role: (sessionUser.role as UserRole) || 'customer',
      storeId: typeof sessionUser.storeId === 'string' ? sessionUser.storeId : '',
      isActive,
    };

    next();
  } catch {
    res.status(401).json({ success: false, message: 'Unauthorized: Invalid session' });
  }
};

export const authorize = (...roles: UserRole[]) => {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!req.user || !roles.includes(req.user.role)) {
      res.status(403).json({ success: false, message: 'Forbidden: Access denied' });
      return;
    }
    next();
  };
};