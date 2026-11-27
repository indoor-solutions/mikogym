import { deleteAccountHandler } from "@/modules/composition";
import { notFound } from "@/modules/shared/not-found";

export const dynamic = "force-dynamic";

export const POST = (request: Request): Promise<Response> => deleteAccountHandler()(request);

// Only POST exists (RF-006): every other method is an unknown route, as upstream answers it.
export const GET = notFound;
export const PUT = notFound;
export const PATCH = notFound;
export const DELETE = notFound;
export const HEAD = notFound;
export const OPTIONS = notFound;
