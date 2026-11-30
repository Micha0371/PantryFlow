// One '@' with text on both sides, no whitespace, and a dot inside the domain
// with text on both sides of it. A scan instead of a backtracking regex (KAN-27).
// Its own module so screens can check an address without loading the Supabase client.
export function isEmailShape(value: string): boolean {
  const at = value.indexOf('@');
  if (at <= 0 || at !== value.lastIndexOf('@') || /\s/u.test(value)) return false;
  const domain = value.slice(at + 1);
  const dot = domain.indexOf('.', 1);
  return dot > 0 && dot < domain.length - 1;
}
