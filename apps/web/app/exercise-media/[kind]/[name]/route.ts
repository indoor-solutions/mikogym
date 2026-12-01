import { mediaHandler } from "@/modules/composition";

export const dynamic = "force-dynamic";

export const GET = async (
  request: Request,
  { params }: { params: Promise<{ kind: string; name: string }> },
): Promise<Response> => mediaHandler()(request, await params);
