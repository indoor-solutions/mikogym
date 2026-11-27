import { dataHandlers } from "@/modules/composition";

export const dynamic = "force-dynamic";

export const GET = (request: Request): Promise<Response> => dataHandlers().get(request);
export const PUT = (request: Request): Promise<Response> => dataHandlers().put(request);
