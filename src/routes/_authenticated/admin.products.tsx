import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import {
  listProducts,
  upsertProduct,
  deleteProduct,
  listCategories,
  upsertCategory,
  deleteCategory,
  getCapturedEmojis,
} from "@/lib/admin.functions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { toast } from "sonner";
import { Pencil, Plus, Trash2, Loader2 } from "lucide-react";

export const Route = createFileRoute("/_authenticated/admin/products")({
  component: ProductsPage,
});

const money = (n: number) => `$${Number(n ?? 0).toFixed(2)}`;
const TYPES = ["account", "key", "code", "subscription"] as const;

function ProductsPage() {
  const qc = useQueryClient();
  const listP = useServerFn(listProducts);
  const listC = useServerFn(listCategories);
  const { data: products, isLoading } = useQuery({ queryKey: ["products"], queryFn: () => listP() });
  const { data: categories } = useQuery({ queryKey: ["categories"], queryFn: () => listC() });

  const delP = useServerFn(deleteProduct);
  const removeProduct = useMutation({
    mutationFn: (id: string) => delP({ data: { id } }),
    onSuccess: () => {
      toast.success("Product deleted");
      qc.invalidateQueries({ queryKey: ["products"] });
    },
    onError: (e: any) => toast.error(e.message),
  });

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold">Products</h1>
        <ProductDialog categories={categories ?? []} />
      </div>

      <CategoriesCard categories={categories ?? []} />

      {isLoading ? (
        <div className="flex h-40 items-center justify-center text-muted-foreground">
          <Loader2 className="mr-2 h-5 w-5 animate-spin" /> Loading…
        </div>
      ) : (
        <div className="grid gap-3">
          {(products ?? []).length === 0 && (
            <p className="text-sm text-muted-foreground">No products yet. Add your first one.</p>
          )}
          {(products ?? []).map((p: any) => (
            <Card key={p.id}>
              <CardContent className="flex flex-wrap items-center justify-between gap-3 py-4">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="font-semibold">{p.title}</span>
                    {!p.is_active && (
                      <span className="rounded bg-muted px-1.5 py-0.5 text-xs text-muted-foreground">hidden</span>
                    )}
                  </div>
                  <div className="text-xs text-muted-foreground">
                    {p.categories?.name ?? "Uncategorized"} · {p.product_type} ·{" "}
                    {p.manual_delivery ? `manual · stock ${p.manual_stock ?? 0}` : `stock ${p.available_stock}`}
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  <span className="font-medium">{money(p.price_usd)}</span>
                  <ProductDialog categories={categories ?? []} product={p} />
                  <Button
                    size="icon"
                    variant="ghost"
                    onClick={() => {
                      if (confirm(`Delete "${p.title}"? This removes its stock too.`)) removeProduct.mutate(p.id);
                    }}
                  >
                    <Trash2 className="h-4 w-4 text-destructive" />
                  </Button>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}

function CategoriesCard({ categories }: { categories: any[] }) {
  const qc = useQueryClient();
  const [name, setName] = useState("");
  const up = useServerFn(upsertCategory);
  const del = useServerFn(deleteCategory);

  const add = useMutation({
    mutationFn: () => up({ data: { name } }),
    onSuccess: () => {
      setName("");
      toast.success("Category added");
      qc.invalidateQueries({ queryKey: ["categories"] });
    },
    onError: (e: any) => toast.error(e.message),
  });
  const remove = useMutation({
    mutationFn: (id: string) => del({ data: { id } }),
    onSuccess: () => {
      toast.success("Category removed");
      qc.invalidateQueries({ queryKey: ["categories"] });
      qc.invalidateQueries({ queryKey: ["products"] });
    },
    onError: (e: any) => toast.error(e.message),
  });

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Categories</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="flex flex-wrap gap-2">
          {categories.length === 0 && <span className="text-sm text-muted-foreground">No categories yet.</span>}
          {categories.map((c) => (
            <span
              key={c.id}
              className="flex items-center gap-2 rounded-full border border-border bg-secondary px-3 py-1 text-sm"
            >
              {c.name}
              <button onClick={() => remove.mutate(c.id)} className="text-muted-foreground hover:text-destructive">
                <Trash2 className="h-3 w-3" />
              </button>
            </span>
          ))}
        </div>
        <div className="flex gap-2">
          <Input placeholder="New category name" value={name} onChange={(e) => setName(e.target.value)} />
          <Button onClick={() => name.trim() && add.mutate()} disabled={add.isPending}>
            <Plus className="mr-1 h-4 w-4" /> Add
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

function ProductDialog({ categories, product }: { categories: any[]; product?: any }) {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState(product?.title ?? "");
  const [description, setDescription] = useState(product?.description ?? "");
  const [price, setPrice] = useState<string>(product ? String(product.price_usd) : "");
  const [type, setType] = useState<string>(product?.product_type ?? "key");
  const [categoryId, setCategoryId] = useState<string>(product?.category_id ?? "none");
  const [subDays, setSubDays] = useState<string>(product?.subscription_days ? String(product.subscription_days) : "");
  const [warranty, setWarranty] = useState<string>(product?.warranty ?? "");
  const [note, setNote] = useState<string>(product?.note ?? "");
  const [active, setActive] = useState<boolean>(product?.is_active ?? true);
  const [iconId, setIconId] = useState<string>(product?.icon_id ?? "none");
  const [manualDelivery, setManualDelivery] = useState<boolean>(product?.manual_delivery ?? false);
  const [manualStock, setManualStock] = useState<string>(
    product?.manual_stock != null ? String(product.manual_stock) : "",
  );

  const capFn = useServerFn(getCapturedEmojis);
  const { data: captured, refetch: refetchEmojis } = useQuery({
    queryKey: ["captured-emojis"],
    queryFn: () => capFn(),
    enabled: open,
  });


  const up = useServerFn(upsertProduct);
  const save = useMutation({
    mutationFn: () =>
      up({
        data: {
          id: product?.id,
          title,
          description: description || null,
          category_id: categoryId === "none" ? null : categoryId,
          price_usd: Number(price),
          product_type: type as any,
          subscription_days: type === "subscription" && subDays ? Number(subDays) : null,
          warranty: warranty || null,
          note: note || null,
          icon_id: iconId === "none" ? null : iconId,
          is_active: active,
          manual_delivery: manualDelivery,
          manual_stock: manualDelivery ? Number(manualStock || 0) : 0,
        },
      }),
    onSuccess: () => {
      toast.success(product ? "Product updated" : "Product created");
      qc.invalidateQueries({ queryKey: ["products"] });
      setOpen(false);
    },
    onError: (e: any) => toast.error(e.message),
  });

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        {product ? (
          <Button size="icon" variant="ghost">
            <Pencil className="h-4 w-4" />
          </Button>
        ) : (
          <Button>
            <Plus className="mr-1 h-4 w-4" /> New product
          </Button>
        )}
      </DialogTrigger>
      <DialogContent className="max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{product ? "Edit product" : "New product"}</DialogTitle>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-2">
            <Label>Title</Label>
            <Input value={title} onChange={(e) => setTitle(e.target.value)} />
          </div>
          <div className="space-y-2">
            <Label>Description</Label>
            <Textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={3} />
          </div>
          <div className="space-y-2">
            <Label>Warranty</Label>
            <Input
              value={warranty}
              onChange={(e) => setWarranty(e.target.value)}
              placeholder="e.g. NON AFTER ACTIVATION"
            />
          </div>
          <div className="space-y-2">
            <Label>Note (shown via “View Note” in the bot)</Label>
            <Textarea value={note} onChange={(e) => setNote(e.target.value)} rows={3} placeholder="Optional buyer instructions / terms" />
          </div>
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <Label>Animated icon (shown before the product name)</Label>
              <Button type="button" size="sm" variant="ghost" onClick={() => refetchEmojis()}>
                Refresh
              </Button>
            </div>
            <Select value={iconId} onValueChange={setIconId}>
              <SelectTrigger>
                <SelectValue placeholder="No icon" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="none">No icon</SelectItem>
                {(captured ?? []).map((e: any) => (
                  <SelectItem key={e.id} value={e.id}>
                    {e.emoji} · {e.id}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <p className="text-xs text-muted-foreground">
              Send the custom (Premium) emoji to your bot, tap Refresh, then pick it here. Animated
              icons need Telegram Premium on the bot owner account.
            </p>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-2">
              <Label>Price (USD)</Label>
              <Input type="number" step="0.01" value={price} onChange={(e) => setPrice(e.target.value)} />
            </div>
            <div className="space-y-2">
              <Label>Type</Label>
              <Select value={type} onValueChange={setType}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {TYPES.map((t) => (
                    <SelectItem key={t} value={t}>
                      {t}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-2">
              <Label>Category</Label>
              <Select value={categoryId} onValueChange={setCategoryId}>
                <SelectTrigger>
                  <SelectValue placeholder="Category" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">Uncategorized</SelectItem>
                  {categories.map((c) => (
                    <SelectItem key={c.id} value={c.id}>
                      {c.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            {type === "subscription" && (
              <div className="space-y-2">
                <Label>Duration (days)</Label>
                <Input type="number" value={subDays} onChange={(e) => setSubDays(e.target.value)} />
              </div>
            )}
          </div>
          <div className="flex items-center justify-between rounded-md border border-border px-3 py-2">
            <Label>Active (visible in bot)</Label>
            <Switch checked={active} onCheckedChange={setActive} />
          </div>
          <div className="space-y-3 rounded-md border border-border px-3 py-3">
            <div className="flex items-center justify-between">
              <div>
                <Label>Manual delivery</Label>
                <p className="text-xs text-muted-foreground">
                  Buyer is charged immediately; you deliver the content by hand from Admin → Orders.
                </p>
              </div>
              <Switch checked={manualDelivery} onCheckedChange={setManualDelivery} />
            </div>
            {manualDelivery && (
              <div className="space-y-2">
                <Label>Manual stock (how many can be ordered)</Label>
                <Input
                  type="number"
                  min={0}
                  value={manualStock}
                  onChange={(e) => setManualStock(e.target.value)}
                  placeholder="e.g. 10"
                />
              </div>
            )}
          </div>
        </div>
        <DialogFooter>
          <Button
            onClick={() => {
              if (!title.trim() || !price || Number(price) < 0) {
                toast.error("Enter a title and valid price");
                return;
              }
              save.mutate();
            }}
            disabled={save.isPending}
          >
            {save.isPending ? "Saving…" : "Save"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
