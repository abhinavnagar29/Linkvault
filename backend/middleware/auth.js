import { findSession } from '../services/sessions.js';
import { HttpError, wrap } from './errors.js';

export const loadUser = wrap(async (req, res, next) => {
    req.session = await findSession(req);
    req.user = req.session?.user ?? null;
    req.userId = req.user?.id;
    next();
});

export const requireUser = (req, res, next) =>
    next(req.userId ? undefined : new HttpError(401, 'Please log in first'));
