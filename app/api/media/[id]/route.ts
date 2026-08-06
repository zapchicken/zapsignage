import { DeleteObjectCommand } from "@aws-sdk/client-s3";
import { NextResponse } from "next/server";
import { requireAdminSessionJson } from "@/lib/admin-auth";
import { getR2Bucket, getR2Client, getR2SignedReadUrl } from "@/lib/r2";
import { getSupabaseServerClient } from "@/lib/supabase-server";

type MediaRow = {
  id: string;
  r2_key: string;
};

type Params = {
  params: Promise<{ id: string }>;
};

async function getMediaById(id: string) {
  const supabase = getSupabaseServerClient();
  const { data, error } = await supabase.from("media").select("*").eq("id", id).single();
  if (error || !data) return null;
  return data as MediaRow;
}

export async function GET(_request: Request, { params }: Params) {
  const { id } = await params;
  const media = await getMediaById(id);
  if (!media) {
    return NextResponse.json({ erro: "Mídia não encontrada." }, { status: 404 });
  }

  const url = await getR2SignedReadUrl({ key: media.r2_key });
  const redirect = NextResponse.redirect(url, { status: 307 });
  redirect.headers.set("Cache-Control", "private, no-store");
  redirect.headers.set("Vary", "Range");
  return redirect;
}

export async function DELETE(_request: Request, { params }: Params) {
  const unauthorized = await requireAdminSessionJson();
  if (unauthorized) return unauthorized;

  const { id } = await params;
  const media = await getMediaById(id);
  if (!media) {
    return NextResponse.json({ ok: true });
  }

  await getR2Client().send(
    new DeleteObjectCommand({
      Bucket: getR2Bucket(),
      Key: media.r2_key,
    }),
  );

  const supabase = getSupabaseServerClient();
  const { error } = await supabase.from("media").delete().eq("id", id);
  if (error) {
    return NextResponse.json({ erro: error.message }, { status: 500 });
  }

  return NextResponse.json({ ok: true });
}
