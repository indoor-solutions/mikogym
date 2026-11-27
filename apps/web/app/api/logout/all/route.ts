import { logoutAllHandler } from "@/modules/composition";

export const dynamic = "force-dynamic";

export const POST = (request: Request): Promise<Response> => logoutAllHandler()(request);
