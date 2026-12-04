import { randomUUID } from "node:crypto";

const HEADER = "x-request-id";
const SAFE_REQUEST_ID = /^[A-Za-z0-9._:-]{1,128}$/;

export function requestId(req, res, next) {
  const incoming = req.get(HEADER);
  req.id =
    incoming && SAFE_REQUEST_ID.test(incoming)
      ? incoming
      : `req_${randomUUID()}`;

  res.setHeader("X-Request-Id", req.id);
  next();
}
