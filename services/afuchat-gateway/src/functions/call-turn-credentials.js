/**
 * Legacy endpoint retained so older clients receive a clear response.
 *
 * New app versions use free peer-to-peer STUN and never request relay
 * credentials.
 */

export const requires = [];

export async function handle(request, env, ctx) {
  return ctx.json(
    { error: "Paid call relays are disabled. Update AfuChat to use direct peer-to-peer calls." },
    410,
  );
}
