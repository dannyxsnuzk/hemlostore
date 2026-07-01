import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { listProducts, listStock, addStock, deleteStockItem } from "@/lib/admin.functions";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { toast } from "sonner";
import { Loader2, Trash2 } from "lucide-react";

export const Route = createFileRoute("/_authenticated/admin/stock")({
  component: StockPage,
});

function StockPage() {
  const qc = useQueryClient();
  const listP = useServerFn(listProducts);
  const { data: products } = useQuery({ queryKey: ["products"], queryFn: () => listP() });
  const [productId, setProductId] = useState<string>("");
  const [bulk, setBulk] = useState("");

  const listS = useServerFn(listStock);
  const { data: stock, isLoading } = useQuery({
    queryKey: ["stock", productId],
    queryFn: () => listS({ data: { productId } }),
    enabled: Boolean(productId),
  });

  const add = useServerFn(addStock);
  const addMut = useMutation({
    mutationFn: () => add({ data: { productId, items: bulk.split("\n") } }),
    onSuccess: (r: any) => {
      toast.success(`Added ${r.added} item(s)`);
      if (r?.broadcast) {
        toast.success(`Restock announced to ${r.broadcast.sent} user(s).`);
      }
      setBulk("");
      qc.invalidateQueries({ queryKey: ["stock", productId] });
      qc.invalidateQueries({ queryKey: ["products"] });
    },
    onError: (e: any) => toast.error(e.message),
  });

  const del = useServerFn(deleteStockItem);
  const delMut = useMutation({
    mutationFn: (id: string) => del({ data: { id } }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["stock", productId] });
      qc.invalidateQueries({ queryKey: ["products"] });
    },
    onError: (e: any) => toast.error(e.message),
  });

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold">Stock</h1>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Add stock</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-2">
            <Label>Product</Label>
            <Select value={productId} onValueChange={setProductId}>
              <SelectTrigger>
                <SelectValue placeholder="Select a product" />
              </SelectTrigger>
              <SelectContent>
                {(products ?? []).map((p: any) => (
                  <SelectItem key={p.id} value={p.id}>
                    {p.title} (stock {p.available_stock})
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <Label>Items — one per line (each line is one deliverable: key, account, code…)</Label>
            <Textarea
              rows={6}
              placeholder={"KEY-AAAA-1111\nuser:pass\ncode123"}
              value={bulk}
              onChange={(e) => setBulk(e.target.value)}
              disabled={!productId}
            />
          </div>
          <Button onClick={() => addMut.mutate()} disabled={!productId || !bulk.trim() || addMut.isPending}>
            {addMut.isPending ? "Adding…" : "Add to stock"}
          </Button>
        </CardContent>
      </Card>

      {productId && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Items</CardTitle>
          </CardHeader>
          <CardContent>
            {isLoading ? (
              <div className="flex h-24 items-center justify-center text-muted-foreground">
                <Loader2 className="mr-2 h-5 w-5 animate-spin" /> Loading…
              </div>
            ) : (stock ?? []).length === 0 ? (
              <p className="text-sm text-muted-foreground">No stock for this product yet.</p>
            ) : (
              <div className="space-y-1">
                {(stock ?? []).map((s: any) => (
                  <div
                    key={s.id}
                    className="flex items-center justify-between gap-2 rounded-md border border-border px-3 py-2 text-sm"
                  >
                    <code className="min-w-0 flex-1 truncate font-mono text-xs">{s.payload}</code>
                    <span
                      className={`rounded-full px-2 py-0.5 text-xs ${
                        s.status === "available"
                          ? "bg-primary/15 text-primary"
                          : "bg-muted text-muted-foreground"
                      }`}
                    >
                      {s.status}
                    </span>
                    {s.status === "available" && (
                      <Button size="icon" variant="ghost" onClick={() => delMut.mutate(s.id)}>
                        <Trash2 className="h-4 w-4 text-destructive" />
                      </Button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
