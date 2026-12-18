import { ValidationError } from '../utils/errors.js';

function formatZodIssues(issues) {
  return issues.map((issue) => ({
    path: issue.path.join('.'),
    message: issue.message,
  }));
}

export function validate({ body, query, params } = {}) {
  return (req, _res, next) => {
    const details = [];
    req.validated = req.validated || {};

    if (params) {
      const parsed = params.safeParse(req.params);
      if (!parsed.success) {
        details.push(
          ...formatZodIssues(parsed.error.issues).map((i) => ({ ...i, location: 'params' })),
        );
      } else {
        req.params = parsed.data;
        req.validated.params = parsed.data;
      }
    }

    if (query) {
      const parsed = query.safeParse(req.query);
      if (!parsed.success) {
        details.push(
          ...formatZodIssues(parsed.error.issues).map((i) => ({ ...i, location: 'query' })),
        );
      } else {
        req.query = parsed.data;
        req.validated.query = parsed.data;
      }
    }

    if (body) {
      const parsed = body.safeParse(req.body);
      if (!parsed.success) {
        details.push(
          ...formatZodIssues(parsed.error.issues).map((i) => ({ ...i, location: 'body' })),
        );
      } else {
        req.body = parsed.data;
        req.validated.body = parsed.data;
      }
    }

    if (details.length > 0) {
      return next(new ValidationError('Request validation failed', details));
    }

    return next();
  };
}
