import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { listUsers, setUserBlocked, adjustBalance } from "@/lib/admin.functions";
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
import { Loader2, Ban, CheckCircle2, Wallet } from "lucide-react";

export const Route = createFileRoute("/_authenticated/admin/users")({
  component: UsersPage,
});

const money = (n: number) => `$${Number(n ?? 0).toFixed(2)}`;

function UsersPage() {
  const qc = useQueryClient();
  const fn = useServerFn(listUsers);
  const { data, isLoading } = useQuery({ queryKey: ["users"], queryFn: () => fn() });

  const block = useServerFn(setUserBlocked);
  const blockMut = useMutation({
    mutationFn: (v: { id: string; blocked: boolean }) => block({ data: v }),
    onSuccess: () => {
      toast.success("Updated");
      qc.invalidateQueries({ queryKey: ["users"] });
    },
    onError: (e: any) => toast.error(e.message),
  });

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold">Users</h1>
      {isLoading ? (
        <div className="flex h-40 items-center justify-center text-muted-foreground">
          <Loader2 className="mr-2 h-5 w-5 animate-spin" /> Loading…
        </div>
      ) : (data ?? []).length === 0 ? (
        <p className="text-sm text-muted-foreground">No bot users yet.</p>
      ) : (
        <div className="grid gap-3">
          {(data ?? []).map((u: any) => (
            <Card key={u.id}>
              <CardContent className="flex flex-wrap items-center justify-between gap-3 py-4">
                <div>
                  <div className="font-semibold">
                    {u.username ? `@${u.username}` : u.first_name ?? "User"}{" "}
                    {u.is_blocked && (
                      <span className="ml-1 rounded bg-destructive/15 px-1.5 py-0.5 text-xs text-destructive">
                        blocked
                      </span>
                    )}
                  </div>
                  <div className="text-xs text-muted-foreground">
                    tg:{u.telegram_id} · joined {new Date(u.created_at).toLocaleDateString()}
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  <span className="font-medium">{money(u.balance_usd)}</span>
                  <AdjustDialog user={u} />
                  <Button
                    size="icon"
                    variant="ghost"
                    onClick={() => blockMut.mutate({ id: u.id, blocked: !u.is_blocked })}
                    title={u.is_blocked ? "Unblock" : "Block"}
                  >
                    {u.is_blocked ? (
                      <CheckCircle2 className="h-4 w-4 text-primary" />
                    ) : (
                      <Ban className="h-4 w-4 text-destructive" />
                    )}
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

function AdjustDialog({ user }: { user: any }) {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const adj = useServerFn(adjustBalance);
  const mut = useMutation({
    mutationFn: () => adj({ data: { id: user.id, amount: Number(amount), note: note || undefined } }),
    onSuccess: () => {
      toast.success("Balance updated");
      qc.invalidateQueries({ queryKey: ["users"] });
      setOpen(false);
      setAmount("");
      setNote("");
    },
    onError: (e: any) => toast.error(e.message),
  });

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="icon" variant="ghost" title="Adjust balance">
          <Wallet className="h-4 w-4" />
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Adjust balance</DialogTitle>
        </DialogHeader>
        <div className="space-y-4">
          <p className="text-sm text-muted-foreground">
            Use a positive number to credit, negative to debit. Current balance: {money(user.balance_usd)}
          </p>
          <div className="space-y-2">
            <Label>Amount (USD)</Label>
            <Input type="number" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="e.g. 10 or -5" />
          </div>
          <div className="space-y-2">
            <Label>Note (optional)</Label>
            <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="reason" />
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
