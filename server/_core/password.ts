import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { EXAMPLE_PASSWORDS } from "./env";

const scryptAsync = promisify(scrypt) as (
  password: string,
  salt: Buffer,
  keylen: number
) => Promise<Buffer>;

const KEY_LENGTH = 64;

export async function hashPassword(password: string) {
  const salt = randomBytes(16);
  const key = await scryptAsync(password, salt, KEY_LENGTH);
  return `scrypt$${salt.toString("base64")}$${key.toString("base64")}`;
}

// A fixed hash so a wrong email takes as long as a wrong password.
const DUMMY_HASH =
  "scrypt$AAAAAAAAAAAAAAAAAAAAAA==$" +
  Buffer.alloc(KEY_LENGTH).toString("base64");

export async function verifyPassword(password: string, stored?: string | null) {
  const [scheme, saltB64, keyB64] = (stored || DUMMY_HASH).split("$");
  if (scheme !== "scrypt" || !saltB64 || !keyB64) return false;
  const expected = Buffer.from(keyB64, "base64");
  const actual = await scryptAsync(
    password,
    Buffer.from(saltB64, "base64"),
    expected.length
  );
  return Boolean(stored) && timingSafeEqual(actual, expected);
}

export function passwordProblem(password: string) {
  if (password.length < 12) return "Password must be at least 12 characters.";
  if (EXAMPLE_PASSWORDS.includes(password.toLowerCase()))
    return "This password is used in examples. Choose another one.";
  return null;
}
