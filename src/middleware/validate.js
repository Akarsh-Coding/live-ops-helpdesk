// Validates req[source] against a Zod schema and stores the parsed result in
// res.locals[source]. (req.query is read-only in Express 5.)
const validate =
  (schema, source = 'body') =>
  (req, res, next) => {
    const result = schema.safeParse(req[source] ?? {});
    if (!result.success) {
      return res.status(400).json({
        success: false,
        message: 'Validation failed',
        errors: result.error.issues.map((issue) => ({
          field: issue.path.join('.') || source,
          message: issue.message,
        })),
      });
    }
    res.locals[source] = result.data;
    return next();
  };

module.exports = validate;
