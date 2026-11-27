import { passkeysHandler } from "@/modules/composition";
import { notFound } from "@/modules/shared/not-found";

export const dynamic = "force-dynamic";

export const GET = (request: Request): Promise<Response> => passkeysHandler()(request);

// Only GET exists (RF-007): adding, renaming or removing a passkey is an unknown route, as upstream answers it.
export const POST = notFound;
export const PUT = notFound;
export const PATCH = notFound;
export const DELETE = notFound;
export const HEAD = notFound;
export const OPTIONS = notFound;
