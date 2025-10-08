import { prisma } from "../../prisma";
import { hashPassword, verifyPassword } from "../../shared/utils/passwords";
import {
  signAccessToken,
  signRefreshToken,
  verifyRefreshToken,
} from "../../shared/utils/tokens";
import { CustomError } from "../../shared/utils/handleError";

type GetUserArgs =
  | { field: "id"; value: string; includePassword?: boolean }
  | { field: "email"; value: string; includePassword?: boolean };

export async function registerSvc(email: string, password: string) {
  const exists = await prisma.user.findUnique({ where: { email } });
  if (exists) throw CustomError("Email already in use", 409, "EMAIL_TAKEN");
  const passwordHash = await hashPassword(password);
  const user = await prisma.user.create({ data: { email, passwordHash } });
  return user;
}

export async function loginSvc(email: string, password: string) {
  const user = await prisma.user.findUnique({ where: { email } });
  if (!user)
    throw CustomError("Invalid credentials", 401, "INVALID_CREDENTIALS");
  const ok = await verifyPassword(password, user.passwordHash);
  if (!ok) throw CustomError("Invalid credentials", 401, "INVALID_CREDENTIALS");
  return user;
}

export async function refreshSvc(refreshToken: string) {
  const payload = verifyRefreshToken(refreshToken); // { id, email, role? }
  if (!payload) {
    throw CustomError(
      "Invalid or expired refresh token",
      403,
      "INVALID_REFRESH_TOKEN"
    );
  }
  const user = await getUserById(payload.id);
  if (!user) {
    throw CustomError("User not found", 404, "USER_NOT_FOUND");
  }

  // issue new access & refresh tokens (rotation optional but recommended)
  const newAccessToken = signAccessToken({
    id: user.id,
    email: user.email,
    role: payload.role,
  });

  return { accessToken: newAccessToken};
}
export async function getUserById(id: string) {
  return prisma.user.findUnique({ where: { id } });
}

// issue both tokens (no DB state)
export async function issueTokens(user: {
  id: string;
  email: string;
  role?: string;
}) {
  const accessToken = signAccessToken({
    id: user.id,
    email: user.email,
    role: user.role,
  });
  const refreshToken = signRefreshToken({
    id: user.id,
    email: user.email,
    role: user.role,
  });
  return { accessToken, refreshToken };
}

export async function getUser(args: GetUserArgs) {
  const where = args.field === "id" ? { id: args.value } : { email: args.value };
  // includePassword is kept in case you want to select passwordHash conditionally
  return prisma.user.findUnique({ where });
}

export async function updateUserPassword(id: string, passwordHash: string) {
  return prisma.user.update({
    where: { id },
    data: { passwordHash },
  });
}