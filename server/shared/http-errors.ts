import type { ErrorRequestHandler, RequestHandler } from "express";

const VERBS = ["use", "get", "post", "put", "patch", "delete"] as const;

/**
 * Express 4 ignores rejected promises, which crashes the process. Wraps every
 * handler registered on the app or router so rejections reach `errorHandler`.
 * Call before registering any route.
 */
export function catchAsyncErrors<T extends object>(target: T): T {
  const methods = target as unknown as Record<string, (...args: unknown[]) => unknown>;
  for (const verb of VERBS) {
    const original = methods[verb].bind(target);
    methods[verb] = (...args: unknown[]) => original(...args.map(wrap));
  }
  return target;
}

function wrap(arg: unknown): unknown {
  // Paths are not functions; error handlers take four arguments.
  if (typeof arg !== "function" || arg.length > 3) return arg;
  const handler = arg as RequestHandler;
  const safe: RequestHandler = (req, res, next) => {
    const result: unknown = handler(req, res, next);
    if (result instanceof Promise) result.catch(next);
  };
  return Object.assign(safe, handler);
}

export const errorHandler: ErrorRequestHandler = (error, req, res, next) => {
  const status = Number((error as { status?: number }).status);
  const name = (error as Error).name ?? "Error";
  // An update or delete aimed at an id that does not exist is the caller's mistake, not a server fault.
  if (name === "PrismaClientKnownRequestError" && (error as { code?: string }).code === "P2025" && !res.headersSent) {
    res.status(404).json({ ok: false, error: "NotFound", messageAr: "السجل المطلوب غير موجود" });
    return;
  }
  const unavailable = /PrismaClient(Initialization|RustPanic|UnknownRequest)/.test(name);
  const code = status >= 400 && status < 500 ? status : unavailable ? 503 : 500;
  if (code >= 500) {
    process.stderr.write(
      JSON.stringify({
        level: "error",
        event: "batka.api.request_failed",
        requestId: res.locals.requestId,
        method: req.method,
        path: req.path,
        error: name,
        message: (error as Error).message,
      }) + "\n",
    );
  }
  if (res.headersSent) {
    next(error);
    return;
  }
  res.status(code).json({
    ok: false,
    error: code === 503 ? "ServiceUnavailable" : code === 500 ? "InternalError" : "BadRequest",
    messageAr:
      code >= 500 ? "حدث خطأ في الخادم، يرجى المحاولة مرة أخرى" : "صيغة الطلب غير صالحة",
  });
};
