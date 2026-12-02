import { Router } from "express";
import { prisma } from "../db.js";
import { requireAuth } from "../session.js";

export const foldersRouter = Router();
foldersRouter.use(requireAuth);

const folderSelect = { id: true, nameCipher: true, parentId: true } as const;

foldersRouter.get("/", async (req, res) => {
  const folders = await prisma.folder.findMany({
    where: { userId: req.session!.userId },
    orderBy: { createdAt: "asc" },
    select: folderSelect,
  });
  res.json({ folders });
});

foldersRouter.post("/", async (req, res) => {
  const nameCipher = String(req.body?.nameCipher ?? "");
  if (!nameCipher) {
    res.status(400).json({ error: "Nombre cifrado requerido" });
    return;
  }
  const parentId = req.body?.parentId ?? null;
  if (parentId !== null && (typeof parentId !== "string" || !parentId.trim())) {
    res.status(400).json({ error: "Carpeta superior no válida" });
    return;
  }
  if (parentId !== null) {
    const parent = await prisma.folder.findFirst({
      where: { id: parentId, userId: req.session!.userId },
      select: { id: true },
    });
    if (!parent) {
      res.status(400).json({ error: "Carpeta superior no encontrada" });
      return;
    }
  }
  const folder = await prisma.folder.create({
    data: { userId: req.session!.userId, nameCipher, parentId },
    select: folderSelect,
  });
  res.json({ folder });
});

foldersRouter.patch("/:id", async (req, res) => {
  const existing = await prisma.folder.findFirst({
    where: { id: req.params.id, userId: req.session!.userId },
  });
  if (!existing) {
    res.status(404).json({ error: "Carpeta no encontrada" });
    return;
  }
  const nameCipher = String(req.body?.nameCipher ?? "");
  if (!nameCipher) {
    res.status(400).json({ error: "Nombre cifrado requerido" });
    return;
  }
  const folder = await prisma.folder.update({
    where: { id: existing.id },
    data: { nameCipher },
    select: folderSelect,
  });
  res.json({ folder });
});

foldersRouter.delete("/:id", async (req, res) => {
  const existing = await prisma.folder.findFirst({
    where: { id: req.params.id, userId: req.session!.userId },
  });
  if (!existing) {
    res.status(404).json({ error: "Carpeta no encontrada" });
    return;
  }
  await prisma.folder.delete({ where: { id: existing.id } });
  res.json({ ok: true });
});
