import "server-only";

// Shared by the request-rendered forms and registration handler. Reading the
// policy must not depend on loading a database driver or connecting to Neon.
export function registrationMode() {
  const mode = process.env.REGISTRATION_MODE ?? (process.env.NODE_ENV === "production" ? "invite" : "open");
  return mode === "invite" || mode === "open" ? mode : "closed";
}
