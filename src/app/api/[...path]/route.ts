import { handle } from "@/server/http";

export const runtime = "nodejs";
export const maxDuration = 60;
export { handle as GET, handle as POST, handle as PUT, handle as PATCH, handle as DELETE };
