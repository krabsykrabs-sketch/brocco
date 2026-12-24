"use client";

import { useT, useLang } from "@/app/features-provider";
import { plural } from "@/lib/i18n";

import { useState, useEffect, useRef } from "react";
import Link from "next/link";
import { PageHeader } from "../nav";
import { emitToast } from "@/lib/toast";
import { useApi, apiJson, jsonInit, apiErrorMessage } from "@/lib/use-api";
import { LoadError, StaleStrip } from "@/app/components/load-state";
import { Sheet } from "@/app/components/sheet";

/**
 * Kitchen helper: scan recipes from cookbook photos (Claude vision extracts
 * the text — the photo isn't stored), browse/search the library, and cook
 * from a detail view with an ingredient checklist. "What can I cook?" hands
 * off to Brocco in chat, where dictating ingredients already works via voice.
 */

interface Recipe {
  id: string;
  title: string;
  ingredients: string[];
  steps: string[];
  tags: string[];
  servings: number | null;
  timeMin: number | null;
  source: string;
  notes: string | null;
  timesCooked: number;
  updatedAt: string;
}

/** Downscale a photo to ~1400px JPEG so uploads stay small and scans fast. */
async function resizeImage(file: File): Promise<{ data: string; mediaType: string }> {
  const bitmap = await createImageBitmap(file);
  const maxDim = 1400;
  const scale = Math.min(1, maxDim / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const ctx = canvas.getContext("2d")!;
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const dataUrl = canvas.toDataURL("image/jpeg", 0.82);
  return { data: dataUrl.split(",")[1], mediaType: "image/jpeg" };
}

function RecipeSheet({
  recipe,
  isNewScan,
  onClose,
  onChanged,
}: {
  recipe: Recipe;
  isNewScan: boolean;
  onClose: () => void;
  onChanged: () => void;
}) {
  const t = useT();
  const lang = useLang();
  const [editing, setEditing] = useState(false);
  const [checked, setChecked] = useState<Set<number>>(new Set());
  const [saving, setSaving] = useState(false);
  // Edit form state
  const [title, setTitle] = useState(recipe.title);
  const [servings, setServings] = useState(recipe.servings?.toString() || "");
  const [timeMin, setTimeMin] = useState(recipe.timeMin?.toString() || "");
  const [tags, setTags] = useState(recipe.tags.join(", "));
  const [ingredients, setIngredients] = useState(recipe.ingredients.join("\n"));
  const [steps, setSteps] = useState(recipe.steps.join("\n"));

  const inputCls = "field";

  const [busy, setBusy] = useState(false);

  // Every mutation below reports its failure: the sheet stays open with the
  // user's edits intact and a toast says what the server said.
  async function handleSaveEdit() {
    setSaving(true);
    try {
      await apiJson(`/api/recipes/${recipe.id}`, jsonInit("PUT", {
        title: title.trim(),
        servings: servings ? Number(servings) : null,
        timeMin: timeMin ? Number(timeMin) : null,
        tags: tags.split(",").map((t) => t.trim().toLowerCase()).filter(Boolean),
        ingredients: ingredients.split("\n").map((i) => i.trim()).filter(Boolean),
        steps: steps.split("\n").map((s) => s.trim()).filter(Boolean),
      }));
      emitToast({ text: t("recipe.saved").replace("{title}", title.trim()), kind: "success" });
      onChanged();
      onClose();
    } catch (e) {
      emitToast({ text: apiErrorMessage(e, t("recipe.saveFailed")), kind: "error" });
    } finally {
      setSaving(false);
    }
  }

  async function handleDiscardScan() {
    setBusy(true);
    try {
      await apiJson(`/api/recipes/${recipe.id}`, { method: "DELETE" });
      onChanged();
      onClose();
    } catch (e) {
      // The scan is already saved server-side — closing now would silently
      // keep a recipe the user asked to throw away.
      emitToast({ text: apiErrorMessage(e, t("workout.couldntDelete")), kind: "error" });
    } finally {
      setBusy(false);
    }
  }

  async function handleDelete() {
    setBusy(true);
    try {
      await apiJson(`/api/recipes/${recipe.id}`, { method: "DELETE" });
    } catch (e) {
      emitToast({ text: apiErrorMessage(e, t("workout.couldntDelete")), kind: "error" });
      setBusy(false);
      return;
    }
    onChanged();
    onClose();
    const snapshot = {
      title: recipe.title, ingredients: recipe.ingredients, steps: recipe.steps,
      tags: recipe.tags, servings: recipe.servings, timeMin: recipe.timeMin, notes: recipe.notes, source: recipe.source,
    };
    emitToast({
      text: t("recipe.deleted").replace("{title}", recipe.title),
      kind: "info",
      action: {
        label: t("common.undo"),
        run: async () => {
          try {
            await apiJson("/api/recipes", jsonInit("POST", snapshot));
          } catch (e) {
            emitToast({ text: apiErrorMessage(e, t("kitchen.changeFailed")), kind: "error" });
          }
          onChanged();
        },
      },
    });
  }

  async function handleCooked() {
    setBusy(true);
    try {
      await apiJson(`/api/recipes/${recipe.id}`, jsonInit("PUT", { cooked: true }));
      emitToast({ text: t("recipe.cookedToast").replace("{title}", recipe.title), kind: "success" });
      onChanged();
      onClose();
    } catch (e) {
      emitToast({ text: apiErrorMessage(e, t("common.couldntSave")), kind: "error" });
    } finally {
      setBusy(false);
    }
  }

  const formMode = editing || isNewScan;
  return (
    <Sheet
      title={isNewScan ? t("recipe.scannedCheck") : editing ? t("recipe.edit") : recipe.title}
      titleSize={formMode ? "sm" : "lg"}
      onClose={onClose}
      busy={saving || busy}
      dismissible={!isNewScan}
      size="lg"
    >
        <div className="pb-1">
          {editing || isNewScan ? (
            <div className="space-y-2.5">
              <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder={t("recipe.title")} aria-label={t("recipe.title")} className={inputCls} />
              <div className="grid grid-cols-2 gap-2">
                <input type="number" value={servings} onChange={(e) => setServings(e.target.value)} placeholder={t("recipe.servings")} aria-label={t("recipe.servings")} className={inputCls} />
                <input type="number" value={timeMin} onChange={(e) => setTimeMin(e.target.value)} placeholder={t("recipe.timeMin")} aria-label={t("recipe.timeMin")} className={inputCls} />
              </div>
              <input value={tags} onChange={(e) => setTags(e.target.value)} placeholder={t("recipe.tagsHint")} aria-label={t("recipe.tagsHint")} className={inputCls} />
              <div>
                <label className="label-xs block mb-1" htmlFor="recipe-ingredients">{t("recipe.ingredientsPerLine")}</label>
                <textarea id="recipe-ingredients" value={ingredients} onChange={(e) => setIngredients(e.target.value)} rows={6} className={inputCls} />
              </div>
              <div>
                <label className="label-xs block mb-1" htmlFor="recipe-steps">{t("recipe.stepsPerLine")}</label>
                <textarea id="recipe-steps" value={steps} onChange={(e) => setSteps(e.target.value)} rows={8} className={inputCls} />
              </div>
              <div className="flex gap-2 pt-1">
                {isNewScan ? (
                  <button onClick={handleDiscardScan} disabled={busy || saving} className="btn-quiet px-4 py-2.5 text-sm disabled:opacity-50">{t("recipe.discard")}</button>
                ) : (
                  <button onClick={() => setEditing(false)} className="btn-quiet px-4 py-2.5 text-sm">{t("common.cancel")}</button>
                )}
                <button
                  onClick={handleSaveEdit}
                  disabled={saving || busy || !title.trim()}
                  className="btn-brocco flex-1 py-2.5 text-sm"
                >
                  {saving ? t("common.saving") : isNewScan ? t("recipe.looksRight") : t("common.save")}
                </button>
              </div>
            </div>
          ) : (
            <>
              <p className="text-xs text-moss font-semibold mb-3">
                {[
                  recipe.servings ? `${recipe.servings} ${plural(lang, recipe.servings, t("recipe.serving"), t("recipe.servingsUnit"))}` : null,
                  recipe.timeMin ? `${recipe.timeMin} ${t("common.min")}` : null,
                  recipe.timesCooked > 0 ? t("recipe.cookedTimes").replace("{n}", String(recipe.timesCooked)) : null,
                ].filter(Boolean).join(" · ")}
                {recipe.tags.length > 0 && (
                  <span className="ml-2">
                    {recipe.tags.map((t) => (
                      <span key={t} className="inline-block px-1.5 py-0.5 bg-ghost rounded-full text-[10px] text-moss font-bold mr-1">{t}</span>
                    ))}
                  </span>
                )}
              </p>

              <h3 className="label-xs mb-1.5">{t("recipe.ingredients")}</h3>
              <div className="mb-4">
                {recipe.ingredients.map((ing, i) => (
                  <button
                    key={i}
                    onClick={() => setChecked((prev) => { const n = new Set(prev); if (n.has(i)) n.delete(i); else n.add(i); return n; })}
                    className="flex items-start gap-2.5 w-full text-left group py-1.5"
                  >
                    <span className={`mt-0.5 w-4 h-4 rounded-md border-2 flex-shrink-0 flex items-center justify-center text-[10px] font-bold transition-colors ${
                      checked.has(i) ? "bg-brocco border-ink text-ink" : "border-ink bg-card group-hover:bg-sprout"
                    }`}>
                      {checked.has(i) && "✓"}
                    </span>
                    <span className={`text-sm ${checked.has(i) ? "text-sage line-through" : "text-ink font-semibold"}`}>{ing}</span>
                  </button>
                ))}
              </div>

              <h3 className="label-xs mb-1.5">{t("recipe.steps")}</h3>
              <ol className="space-y-2.5 mb-4">
                {recipe.steps.map((step, i) => (
                  <li key={i} className="flex gap-2.5">
                    <span className="flex-shrink-0 w-5 h-5 bg-sprout border border-ink/60 rounded-full text-[11px] text-leaf font-bold flex items-center justify-center mt-0.5 tabular-nums">{i + 1}</span>
                    <p className="text-sm text-ink font-semibold leading-relaxed">{step}</p>
                  </li>
                ))}
              </ol>

              {recipe.notes && (
                <p className="text-xs text-moss font-semibold italic mb-4 border-l-2 border-shade pl-2">{recipe.notes}</p>
              )}

              <div className="space-y-2 pt-1">
                <div className="flex gap-2">
                  <button onClick={handleCooked} disabled={busy} className="btn-brocco flex-1 py-2.5 text-sm">
                    {t("recipe.iCookedThis")}
                  </button>
                  <button onClick={() => setEditing(true)} className="btn-quiet px-4 py-2.5 text-sm">{t("common.edit")}</button>
                  <button onClick={handleDelete} disabled={busy} className="btn-danger px-4 py-2.5 text-sm disabled:opacity-50">{t("common.delete")}</button>
                </div>
              </div>
            </>
          )}
        </div>
    </Sheet>
  );
}

const MAX_PAGES = 4;

/**
 * "Always in stock" pantry staples — ingredients Brocco assumes are available
 * in every recipe suggestion without the user listing them (curry paste,
 * chickpeas, …). Stored on the profile; also editable via chat
 * (manage_recipe staples_add/staples_remove).
 */
function StaplesSection() {
  const t = useT();
  const { data, error, loading, refresh, mutate } = useApi<{ staples?: string[] }>("/api/recipes/staples");
  const staples = data?.staples || [];
  const loaded = !!data;
  const [input, setInput] = useState("");

  async function save(next: string[]) {
    // Never save over a list that didn't load: PUT replaces the whole list,
    // so "add one" on a falsely-empty list would wipe the real one.
    if (!loaded) return;
    const prev = staples;
    mutate({ staples: next }); // optimistic — the chips are the control
    try {
      const d = await apiJson<{ staples?: string[] }>("/api/recipes/staples", jsonInit("PUT", { staples: next }));
      mutate({ staples: d.staples || next });
    } catch (e) {
      mutate({ staples: prev });
      emitToast({ text: apiErrorMessage(e, t("kitchen.staplesSaveFailed")), kind: "error" });
    }
  }

  function addFromInput() {
    // Allow comma-separated entry: "curry paste, chickpeas, coconut milk"
    const items = input.split(",").map((s) => s.trim()).filter(Boolean);
    if (items.length === 0 || !loaded) return;
    setInput("");
    save([...staples, ...items]);
  }

  return (
    <div className="sticker px-4 py-3">
      <p className="text-sm font-bold text-ink">{t("kitchen.alwaysInStock")}</p>
      <p className="text-[11px] text-moss font-semibold mt-0.5 mb-2">
        {t("kitchen.staplesHint")}
      </p>
      {!loaded && error && !loading && <div className="mb-2"><LoadError error={error} onRetry={refresh} compact /></div>}
      {loaded && staples.length > 0 && (
        <div className="flex flex-wrap gap-1.5 mb-2">
          {staples.map((s) => (
            <span
              key={s}
              className="inline-flex items-center gap-1 bg-ghost border-2 border-ink rounded-full pl-2.5 pr-1 py-0.5 text-xs text-ink font-bold"
            >
              {s}
              <button
                onClick={() => save(staples.filter((x) => x !== s))}
                aria-label={t("kitchen.remove").replace("{item}", s)}
                className="tap-target w-4 h-4 flex items-center justify-center rounded-full text-moss hover:text-clay"
              >
                ×
              </button>
            </span>
          ))}
        </div>
      )}
      <div className="flex gap-2">
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter") addFromInput(); }}
          placeholder={t("kitchen.staplesPlaceholder")}
          aria-label={t("kitchen.alwaysInStock")}
          disabled={!loaded}
          className="field flex-1 disabled:opacity-60"
        />
        <button
          onClick={addFromInput}
          disabled={!input.trim() || !loaded}
          className="btn-quiet px-3 text-xs disabled:opacity-40"
        >
          {t("kitchen.add")}
        </button>
      </div>
    </div>
  );
}

export default function KitchenView() {
  const t = useT();
  const lang = useLang();
  const [query, setQuery] = useState("");
  // The search box filters server-side; debounce so each keystroke isn't a request.
  const [search, setSearch] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => setSearch(query.trim()), query ? 250 : 0);
    return () => clearTimeout(timer);
  }, [query]);
  const { data, error, loading, fetchedAt, refresh: fetchRecipes } = useApi<{ recipes?: Recipe[] }>(
    `/api/recipes${search ? `?q=${encodeURIComponent(search)}` : ""}`,
    { keepPrevious: true, domains: ["recipes"] },
  );
  const recipes = data?.recipes || [];
  const [scanning, setScanning] = useState(false);
  const [open, setOpen] = useState<{ recipe: Recipe; isNewScan: boolean } | null>(null);
  // Staged cookbook pages: on phones the camera submits after ONE shot, so
  // multi-page recipes need a tray to collect shots before a single scan.
  const [pages, setPages] = useState<{ file: File; url: string }[]>([]);
  const pagesRef = useRef(pages);
  pagesRef.current = pages;
  const fileRef = useRef<HTMLInputElement>(null);
  // Separate input without `capture`, so desktop (and mobile "photo library")
  // can pick existing images — screenshots of a recipe are often easier than
  // photographing a page.
  const uploadRef = useRef<HTMLInputElement>(null);

  // Release thumbnail object URLs when leaving the page mid-staging
  useEffect(() => {
    return () => pagesRef.current.forEach((p) => URL.revokeObjectURL(p.url));
  }, []);

  function addFiles(files: FileList | null) {
    // Snapshot NOW: a FileList is a live view into the input, and the value
    // reset below empties it before React's state updater runs.
    const picked = files ? Array.from(files) : [];
    // Clear both pickers: either one may have supplied these files.
    if (fileRef.current) fileRef.current.value = "";
    if (uploadRef.current) uploadRef.current.value = "";
    if (picked.length === 0) return;
    setPages((prev) => {
      const next = [...prev];
      for (const file of picked) {
        if (next.length >= MAX_PAGES) {
          emitToast({ text: t("kitchen.maxPages").replace("{n}", String(MAX_PAGES)), kind: "info" });
          break;
        }
        next.push({ file, url: URL.createObjectURL(file) });
      }
      return next;
    });
  }

  function removePage(index: number) {
    setPages((prev) => {
      const removed = prev[index];
      if (removed) URL.revokeObjectURL(removed.url);
      return prev.filter((_, i) => i !== index);
    });
  }

  function clearPages() {
    setPages((prev) => {
      prev.forEach((p) => URL.revokeObjectURL(p.url));
      return [];
    });
  }

  async function scanPages() {
    if (pages.length === 0) return;
    setScanning(true);
    try {
      const images = await Promise.all(pages.map((p) => resizeImage(p.file)));
      let scanned: { recipe: Recipe };
      try {
        scanned = await apiJson<{ recipe: Recipe }>("/api/recipes/scan", jsonInit("POST", { images }));
      } catch (e) {
        // keep the staged pages so a retry doesn't mean re-photographing
        emitToast({ text: apiErrorMessage(e, t("kitchen.scanFailed")), kind: "error" });
        return;
      }
      clearPages();
      void fetchRecipes();
      setOpen({ recipe: scanned.recipe, isNewScan: true });
    } catch {
      emitToast({ text: t("kitchen.photosFailed"), kind: "error" });
    } finally {
      setScanning(false);
    }
  }

  return (
    <main className="min-h-screen max-w-2xl mx-auto px-4">
      <PageHeader title={t("nav.kitchen")} />

      <div className="mt-4 space-y-4 pb-8">
        {/* Actions */}
        <div className="grid grid-cols-2 gap-2">
          <button
            onClick={() => fileRef.current?.click()}
            disabled={scanning || pages.length >= MAX_PAGES}
            className="sticker sticker-press flex flex-col items-center gap-1 disabled:opacity-60 px-4 py-4"
          >
            <span className="text-2xl">📸</span>
            <span className="text-sm font-bold text-ink">{t("kitchen.scanRecipe")}</span>
            <span className="text-[10px] text-moss font-semibold">{t("kitchen.scanRecipeSub")}</span>
          </button>
          <Link
            href="/kitchen/chat"
            className="btn-brocco flex flex-col items-center gap-1 px-4 py-4"
          >
            <span className="text-2xl">🥦</span>
            <span className="text-sm font-extrabold">{t("kitchen.cookWithBrocco")}</span>
            <span className="text-[10px] text-leaf font-bold">{t("kitchen.cookWithBroccoSub")}</span>
          </Link>
        </div>
        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          capture="environment"
          multiple
          onChange={(e) => addFiles(e.target.files)}
          className="hidden"
          aria-label={t("kitchen.scanPhotos")}
        />
        <input
          ref={uploadRef}
          type="file"
          accept="image/*"
          multiple
          onChange={(e) => addFiles(e.target.files)}
          className="hidden"
          aria-label={t("kitchen.uploadImages")}
        />

        {pages.length < MAX_PAGES && (
          <button
            onClick={() => uploadRef.current?.click()}
            disabled={scanning}
            className="w-full text-xs font-bold text-moss underline underline-offset-4 decoration-shade min-h-11 disabled:opacity-60"
          >
            {t("kitchen.orUpload")}
          </button>
        )}

        {/* Staged pages tray — collect all pages of a recipe, then scan once */}
        {pages.length > 0 && (
          <div className="sticker bg-sprout p-3" data-testid="scan-tray">
            <p className="text-xs font-bold text-ink mb-2">
              {t("kitchen.recipePages").replace("{n}", String(pages.length)).replace("{max}", String(MAX_PAGES))}
            </p>
            <div className="flex gap-2 mb-3 overflow-x-auto">
              {pages.map((p, i) => (
                <div key={p.url} className="relative flex-shrink-0">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={p.url} alt={t("kitchen.pageN").replace("{n}", String(i + 1))} className="w-16 h-20 object-cover rounded-lg border-2 border-ink" />
                  <span className="absolute bottom-0.5 left-0.5 px-1 bg-ink/80 rounded text-[9px] text-cream font-bold">{i + 1}</span>
                  <button
                    onClick={() => removePage(i)}
                    disabled={scanning}
                    aria-label={t("kitchen.removePage").replace("{n}", String(i + 1))}
                    className="tap-target absolute -top-1.5 -right-1.5 w-5 h-5 bg-card border-2 border-ink rounded-full text-ink hover:text-clay text-xs leading-none"
                  >
                    ×
                  </button>
                </div>
              ))}
              {pages.length < MAX_PAGES && (
                <button
                  onClick={() => fileRef.current?.click()}
                  disabled={scanning}
                  className="flex-shrink-0 w-16 h-20 border-2 border-dashed border-ink/40 hover:border-ink rounded-lg text-moss hover:text-ink text-xs font-bold transition-colors whitespace-pre-line"
                >
                  {t("kitchen.addPage")}
                </button>
              )}
            </div>
            <div className="flex gap-2">
              <button
                onClick={clearPages}
                disabled={scanning}
                className="btn-quiet px-4 py-2 text-sm disabled:opacity-40"
              >
                {t("common.cancel")}
              </button>
              <button
                onClick={scanPages}
                disabled={scanning}
                className="btn-brocco flex-1 py-2 text-sm"
              >
                {scanning ? t("kitchen.readingPages") : `${t("kitchen.scanButton")} (${pages.length} ${plural(lang, pages.length, t("unit.page"), t("unit.pages"))})`}
              </button>
            </div>
          </div>
        )}

        {/* Pantry staples */}
        <StaplesSection />

        {/* Search */}
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t("kitchen.searchPlaceholder")}
          aria-label={t("kitchen.searchPlaceholder")}
          type="search"
          enterKeyHint="search"
          className="field"
        />

        {/* Library */}
        <StaleStrip error={data ? error : null} fetchedAt={fetchedAt} onRetry={fetchRecipes} />
        {!data ? (
          error && !loading ? (
            <LoadError error={error} onRetry={fetchRecipes} />
          ) : (
            <p className="text-center text-sm text-moss font-semibold py-8">{t("common.loading")}</p>
          )
        ) : recipes.length === 0 ? (
          <div className="text-center py-10">
            <p className="text-3xl mb-2">🍳</p>
            <p className="text-sm text-ink font-bold">{query ? t("kitchen.noMatch") : t("kitchen.empty")}</p>
            {!query && (
              <p className="text-xs text-moss font-semibold mt-1">{t("kitchen.emptyHint")}</p>
            )}
          </div>
        ) : (
          <div className="space-y-2">
            {recipes.map((r) => (
              <button
                key={r.id}
                onClick={() => setOpen({ recipe: r, isNewScan: false })}
                className="sticker sticker-press w-full text-left px-4 py-3"
              >
                <div className="flex items-center gap-2">
                  <p className="text-sm font-bold text-ink truncate flex-1">{r.title}</p>
                  {r.source === "photo" && <span className="text-[10px] flex-shrink-0">📸</span>}
                  {r.timesCooked > 0 && <span className="text-[10px] text-sage font-bold flex-shrink-0 tabular-nums">{r.timesCooked}×</span>}
                </div>
                <p className="text-xs text-moss font-semibold truncate mt-0.5">
                  {[
                    r.timeMin ? `${r.timeMin} ${t("common.min")}` : null,
                    r.servings ? `${r.servings} ${plural(lang, r.servings, t("recipe.serving"), t("recipe.servingsUnit"))}` : null,
                    ...r.tags.slice(0, 3),
                  ].filter(Boolean).join(" · ") ||
                    `${r.ingredients.length} ${plural(lang, r.ingredients.length, t("recipe.ingredient"), t("recipe.ingredientsUnit"))}`}
                </p>
              </button>
            ))}
          </div>
        )}
      </div>

      {open && (
        <RecipeSheet
          recipe={open.recipe}
          isNewScan={open.isNewScan}
          onClose={() => setOpen(null)}
          onChanged={() => void fetchRecipes()}
        />
      )}
    </main>
  );
}
