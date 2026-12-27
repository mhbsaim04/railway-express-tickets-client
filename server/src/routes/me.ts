import { Router } from "express";
import { ObjectId } from "mongodb";
import { requireAuth } from "../auth/verify.ts";
import { normalizeRole } from "../auth/roles.ts";
import { db } from "../config/db.ts";
import { AppError } from "../lib/errors.ts";
import { sendSuccess } from "../lib/http.ts";
import { toIsoString } from "../modules/catalog/types.ts";

interface MeUserDoc {
  _id: ObjectId;
  name?: string | null;
  email?: string;
  emailVerified?: boolean;
  role?: string;
  createdAt?: Date;
}

const usersCollection = db.collection<MeUserDoc>("users");

const router = Router();

/**
 * GET /api/v1/me — current profile with the server-owned role read from
 * `users` (never from the token), so role changes are visible immediately.
 */
router.get("/", ...requireAuth, async (req, res) => {
  const context = req.auth;
  if (!context) {
    throw new AppError("UNAUTHENTICATED", "Authentication is required.");
  }

  const user = await usersCollection.findOne(
    { _id: new ObjectId(context.userId) },
    {
      projection: {
        _id: 1,
        name: 1,
        email: 1,
        emailVerified: 1,
        role: 1,
        createdAt: 1,
      },
    },
  );

  if (!user) {
    throw new AppError("UNAUTHENTICATED", "Authentication is required.");
  }

  sendSuccess(req, res, {
    id: user._id.toString(),
    name: user.name ?? null,
    email: user.email ?? context.email,
    emailVerified: user.emailVerified === true,
    role: normalizeRole(user.role),
    createdAt: toIsoString(user.createdAt),
  });
});

export default router;
