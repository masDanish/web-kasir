import { connection } from "next/server";
import { ThemeDefault } from "@/components/theme-default";
import { appearanceCss, BACKGROUND_KEY, toAppearance } from "@/lib/core/appearance";
import { prisma } from "@/lib/core/prisma";

/** Memasang tema dan background dari pengaturan ke seluruh aplikasi. Harus di dalam Suspense. */
export async function AppearanceStyle() {
  await connection(); // jangan membaca database saat build
  const [row, image] = await Promise.all([
    prisma.setting.findUnique({ where: { key: "tampilan" } }),
    prisma.appImage.findUnique({ where: { key: BACKGROUND_KEY }, select: { updatedAt: true } }),
  ]);
  const a = toAppearance(row?.value);
  return (
    <>
      <style dangerouslySetInnerHTML={{ __html: appearanceCss(a, image?.updatedAt.getTime() ?? null) }} />
      <ThemeDefault theme={a.theme} />
    </>
  );
}
