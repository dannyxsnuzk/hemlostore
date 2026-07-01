import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import {
  listResellers,
  createReseller,
  setResellerActive,
  rotateResellerKey,
  topupReseller,
  listResellerOrders,
} from "@/lib/reseller/admin.functions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { toast } from "sonner";
import { Loader2, Plus, Wallet, KeyRound, Power, PowerOff, Copy, ScrollText } from "lucide-react";

export const Route = createFileRoute("/_authenticated/admin/resellers")({
  component: ResellersPage,
});

const money = (n: number) => `$${Number(n ?? 0).toFixed(2)}`;
const API_BASE = "/api/public/reseller";

function copy(text: string) {
  navigator.clipboard?.writeText(text);
  toast.success("Copied");
}

function ResellersPage() {
  const fn = useServerFn(listResellers);
  const { data, isLoading } = useQuery({ queryKey: ["resellers"], queryFn: () => fn() });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">Resellers</h1>
          <p className="text-sm text-muted-foreground">
            Partners who buy your products through the API using a prepaid balance.
          </p>
        </div>
        <CreateDialog />
      </div>

      <ApiDocsCard />

      {isLoading ? (
        <div className="flex h-40 items-center justify-center text-muted-foreground">
          <Loader2 className="mr-2 h-5 w-5 animate-spin" /> Loading…
        </div>
      ) : (data ?? []).length === 0 ? (
        <p className="text-sm text-muted-foreground">No resellers yet. Create one to share API access.</p>
      ) : (
        <div className="grid gap-3">
          {(data ?? []).map((r: any) => (
            <Card key={r.id}>
              <CardContent className="flex flex-wrap items-center justify-between gap-3 py-4">
                <div>
                  <div className="font-semibold">
                    {r.name}{" "}
                    {!r.is_active && (
                      <span className="ml-1 rounded bg-destructive/15 px-1.5 py-0.5 text-xs text-destructive">
                        disabled
                      </span>
                    )}
                  </div>
                  <div className="font-mono text-xs text-muted-foreground">
                    {r.api_key_prefix} · joined {new Date(r.created_at).toLocaleDateString()}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium">{money(r.balance_usd)}</span>
                  <TopupDialog reseller={r} />
                  <OrdersDialog reseller={r} />
                  <RotateButton reseller={r} />
                  <ToggleButton reseller={r} />
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}

function CreateDialog() {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [newKey, setNewKey] = useState<string | null>(null);
  const create = useServerFn(createReseller);
  const mut = useMutation({
    mutationFn: () => create({ data: { name } }),
    onSuccess: (res: any) => {
      setNewKey(res.apiKey);
      setName("");
      qc.invalidateQueries({ queryKey: ["resellers"] });
    },
    onError: (e: any) => toast.error(e.message),
  });

  const close = () => {
    setOpen(false);
    setNewKey(null);
  };

  return (
    <Dialog open={open} onOpenChange={(o) => (o ? setOpen(true) : close())}>
      <DialogTrigger asChild>
        <Button>
          <Plus className="mr-2 h-4 w-4" /> New reseller
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{newKey ? "API key created" : "New reseller"}</DialogTitle>
        </DialogHeader>
        {newKey ? (
          <div className="space-y-3">
            <p className="text-sm text-muted-foreground">
              Copy this key now — it's shown only once and cannot be recovered. Share it securely with your partner.
            </p>
            <div className="flex items-center gap-2 rounded-md border border-border bg-muted/40 p-2">
              <code className="flex-1 break-all text-xs">{newKey}</code>
              <Button size="icon" variant="ghost" onClick={() => copy(newKey)}>
                <Copy className="h-4 w-4" />
              </Button>
            </div>
            <Button className="w-full" onClick={close}>
              Done
            </Button>
          </div>
        ) : (
          <>
            <div className="space-y-2">
              <Label>Reseller name</Label>
              <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Partner Bot" />
            </div>
            <DialogFooter>
              <Button onClick={() => name && mut.mutate()} disabled={!name || mut.isPending}>
                {mut.isPending ? "Creating…" : "Create & generate key"}
              </Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

function TopupDialog({ reseller }: { reseller: any }) {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [amount, setAmount] = useState("");
  const topup = useServerFn(topupReseller);
  const mut = useMutation({
    mutationFn: () => topup({ data: { id: reseller.id, amount: Number(amount) } }),
    onSuccess: () => {
      toast.success("Balance updated");
      qc.invalidateQueries({ queryKey: ["resellers"] });
      setOpen(false);
      setAmount("");
    },
    onError: (e: any) => toast.error(e.message),
  });

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="icon" variant="ghost" title="Top up balance">
          <Wallet className="h-4 w-4" />
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Top up {reseller.name}</DialogTitle>
        </DialogHeader>
        <div className="space-y-4">
          <p className="text-sm text-muted-foreground">
            Positive to credit, negative to deduct. Current: {money(reseller.balance_usd)}
          </p>
          <div className="space-y-2">
            <Label>Amount (USD)</Label>
            <Input type="number" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="e.g. 100 or -20" />
          </div>
        </div>
        <DialogFooter>
          <Button onClick={() => amount && mut.mutate()} disabled={!amount || mut.isPending}>
            {mut.isPending ? "Saving…" : "Apply"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function OrdersDialog({ reseller }: { reseller: any }) {
  const [open, setOpen] = useState(false);
  const fn = useServerFn(listResellerOrders);
  const { data, isLoading } = useQuery({
    queryKey: ["reseller-orders", reseller.id],
    queryFn: () => fn({ data: { id: reseller.id } }),
    enabled: open,
  });

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="icon" variant="ghost" title="View orders">
          <ScrollText className="h-4 w-4" />
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{reseller.name} — recent orders</DialogTitle>
        </DialogHeader>
        {isLoading ? (
          <div className="flex h-24 items-center justify-center text-muted-foreground">
            <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Loading…
          </div>
        ) : (data ?? []).length === 0 ? (
          <p className="text-sm text-muted-foreground">No orders yet.</p>
        ) : (
          <div className="max-h-80 space-y-2 overflow-y-auto">
            {(data ?? []).map((o: any) => (
              <div key={o.id} className="flex items-center justify-between rounded-md border border-border p-2 text-sm">
                <div>
                  <div className="font-medium">{o.product_title}</div>
                  <div className="text-xs text-muted-foreground">
                    ×{o.quantity} · {new Date(o.created_at).toLocaleString()}
                  </div>
                </div>
                <span className="font-medium">{money(o.amount_usd)}</span>
              </div>
            ))}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

function RotateButton({ reseller }: { reseller: any }) {
  const [open, setOpen] = useState(false);
  const [newKey, setNewKey] = useState<string | null>(null);
  const rotate = useServerFn(rotateResellerKey);
  const mut = useMutation({
    mutationFn: () => rotate({ data: { id: reseller.id } }),
    onSuccess: (res: any) => setNewKey(res.apiKey),
    onError: (e: any) => toast.error(e.message),
  });

  return (
    <Dialog open={open} onOpenChange={(o) => { setOpen(o); if (!o) setNewKey(null); }}>
      <DialogTrigger asChild>
        <Button size="icon" variant="ghost" title="Rotate API key">
          <KeyRound className="h-4 w-4" />
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Rotate API key</DialogTitle>
        </DialogHeader>
        {newKey ? (
          <div className="space-y-3">
            <p className="text-sm text-muted-foreground">
              New key generated — the old one no longer works. Copy it now, it won't be shown again.
            </p>
            <div className="flex items-center gap-2 rounded-md border border-border bg-muted/40 p-2">
              <code className="flex-1 break-all text-xs">{newKey}</code>
              <Button size="icon" variant="ghost" onClick={() => copy(newKey)}>
                <Copy className="h-4 w-4" />
              </Button>
            </div>
            <Button className="w-full" onClick={() => setOpen(false)}>Done</Button>
          </div>
        ) : (
          <>
            <p className="text-sm text-muted-foreground">
              This will invalidate {reseller.name}'s current key. They'll need the new one to keep using the API.
            </p>
            <DialogFooter>
              <Button variant="destructive" onClick={() => mut.mutate()} disabled={mut.isPending}>
                {mut.isPending ? "Rotating…" : "Rotate key"}
              </Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

function ToggleButton({ reseller }: { reseller: any }) {
  const qc = useQueryClient();
  const toggle = useServerFn(setResellerActive);
  const mut = useMutation({
    mutationFn: () => toggle({ data: { id: reseller.id, is_active: !reseller.is_active } }),
    onSuccess: () => {
      toast.success("Updated");
      qc.invalidateQueries({ queryKey: ["resellers"] });
    },
    onError: (e: any) => toast.error(e.message),
  });
  return (
    <Button
      size="icon"
      variant="ghost"
      title={reseller.is_active ? "Disable" : "Enable"}
      onClick={() => mut.mutate()}
      disabled={mut.isPending}
    >
      {reseller.is_active ? (
        <PowerOff className="h-4 w-4 text-destructive" />
      ) : (
        <Power className="h-4 w-4 text-primary" />
      )}
    </Button>
  );
}

function ApiDocsCard() {
  const origin = typeof window !== "undefined" ? window.location.origin : "https://your-site.lovable.app";
  return (
    <Card>
      <CardContent className="space-y-3 py-4 text-sm">
        <div className="font-semibold">API for resellers</div>
        <p className="text-muted-foreground">
          Share these endpoints with your partner. Every request needs the header{" "}
          <code className="rounded bg-muted px-1">X-API-Key: their_key</code>. Prices match your store; each order
          is charged to their prepaid balance.
        </p>
        <pre className="overflow-x-auto rounded-md border border-border bg-muted/40 p-3 text-xs leading-relaxed">
{`# List products + stock
GET  ${origin}${API_BASE}/products

# Check prepaid balance
GET  ${origin}${API_BASE}/balance

# Place an order (returns delivered links)
POST ${origin}${API_BASE}/order
     { "product_id": "<uuid>", "quantity": 5 }

# Look up a past order
GET  ${origin}${API_BASE}/order?id=<order_uuid>`}
        </pre>
      </CardContent>
    </Card>
  );
}
