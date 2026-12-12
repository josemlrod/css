export function isOperatorEmail(email: string | undefined) {
  if (!email) return false;

  const allowed = (process.env.OPERATOR_ALLOWED_EMAILS ?? '')
    .split(',')
    .map((entry) => entry.trim().toLowerCase())
    .filter(Boolean);

  return allowed.includes(email.trim().toLowerCase());
}
