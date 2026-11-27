import { configHandler } from "@/modules/composition";

export const dynamic = "force-dynamic";

export const GET = (request: Request): Promise<Response> => configHandler()(request);
