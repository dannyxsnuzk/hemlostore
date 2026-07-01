import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { listOrders, deliverManualOrder } from "@/lib/admin.functions";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { toast } from "sonner";
import { Loader2, Send } from "lucide-react";

export const Route = createFileRoute("/_authenticated/admin/orders")({
  component: OrdersPage,
});

const money = (n: number) => `$${Number(n ?? 0).toFixed(2)}`;

function OrdersPage() {
  const fn = useServerFn(listOrders);
  const { data, isLoading } = useQuery({ queryKey: ["orders"], queryFn: () => fn() });

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold">Orders</h1>
      {isLoading ? (
        <div className="flex h-40 items-center justify-center text-muted-foreground">
          <Loader2 className="mr-2 h-5 w-5 animate-spin" /> Loading…
        </div>
      ) : (data ?? []).length === 0 ? (
        <p className="text-sm text-muted-foreground">No orders yet.</p>
      ) : (
        <div className="grid gap-3">
          {(data ?? []).map((o: any) => (
            <Card key={o.id}>
              <CardContent className="flex flex-wrap items-center justify-between gap-3 py-4">
                <div className="min-w-0">
                  <div className="font-semibold">
                    {o.product_title}
                    {o.quantity > 1 ? ` ×${o.quantity}` : ""}
                  </div>
                  <div className="text-xs text-muted-foreground">
                    {o.bot_users?.username ? `@${o.bot_users.username}` : `tg:${o.bot_users?.telegram_id ?? "?"}`} ·{" "}
                    {o.payment_method ?? "—"} · {new Date(o.created_at).toLocaleString()}
                  </div>
                  {o.status === "delivered" && o.delivered_payload && (
                    <code className="mt-1 block max-w-md truncate font-mono text-xs text-muted-foreground">
                      {o.delivered_payload}
                    </code>
                  )}
                </div>
                <div className="flex items-center gap-3">
                  <span className="font-medium">{money(o.amount_usd)}</span>
                  <span
                    className={`rounded-full px-2 py-0.5 text-xs ${
                      o.status === "delivered"
                        ? "bg-primary/15 text-primary"
                        : o.status === "paid"
                          ? "bg-chart-2/15 text-chart-2"
                          : o.status === "cancelled"
                            ? "bg-destructive/15 text-destructive"
                            : "bg-muted text-muted-foreground"
                    }`}
                  >
                    {o.status === "paid" ? "awaiting delivery" : o.status}
                  </span>
                  {o.status === "paid" && <DeliverDialog order={o} />}
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}

function DeliverDialog({ order }: { order: any }) {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [payload, setPayload] = useState("");
  const deliver = useServerFn(deliverManualOrder);

  const mut = useMutation({
    mutationFn: () => deliver({ data: { id: order.id, payload } }),
    onSuccess: () => {
      toast.success("Delivered to the buyer");
      setPayload("");
      setOpen(false);
      qc.invalidateQueries({ queryKey: ["orders"] });
    },
    onError: (e: any) => toast.error(e.message),
  });

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="sm">
          <Send className="mr-1 h-4 w-4" /> Deliver
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            Deliver — {order.product_title}
            {order.quantity > 1 ? ` ×${order.quantity}` : ""}
          </DialogTitle>
        </DialogHeader>
        <div className="space-y-2">
          <Label>Content to send the buyer</Label>
          <Textarea
            rows={6}
            placeholder={"Paste the account / key / code / instructions here…"}
            value={payload}
            onChange={(e) => setPayload(e.target.value)}
          />
          <p className="text-xs text-muted-foreground">
            This exact text is sent to the buyer in the bot, then the order is marked delivered.
          </p>
        </div>
        <DialogFooter>
          <Button onClick={() => payload.trim() && mut.mutate()} disabled={!payload.trim() || mut.isPending}>
            {mut.isPending ? "Sending…" : "Send & mark delivered"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
