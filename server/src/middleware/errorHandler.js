export const notFound = (req, res, next) => {
  const error = new Error(`Endpoint Not Found - ${req.originalUrl}`);
  res.status(404);
  next(error);
};

export const errorHandler = (err, req, res, next) => {
  const statusCode = err.statusCode || (res.statusCode === 200 ? 500 : res.statusCode);
  console.error(`⚠️ API Error [${req.method} ${req.url}]:`, err.message);

  // Optional Pilot Monitoring hook (fires only when SENTRY_DSN is configured in production)
  if (statusCode >= 500 && process.env.SENTRY_DSN) {
    console.error('📡 [Monitoring Hook]', {
      method: req.method,
      url: req.originalUrl,
      tenantId: req.tenantId ? String(req.tenantId) : null,
      message: err.message,
    });
  }

  res.status(statusCode).json({
    success: false,
    message: err.message || 'Internal Server Error',
    code: err.code || undefined,
    stack: process.env.NODE_ENV === 'production' ? null : err.stack,
  });
};
