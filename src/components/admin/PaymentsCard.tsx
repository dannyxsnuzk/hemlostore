import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  getPaymentsConfig,
  setPaymentMethod,
  setPaymentIcon,
  testPaymentConnection,
} from "@/lib/admin.functions";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Badge } from "@/components/ui/badge";
import { Loader2, CheckCircle2, AlertTriangle, Sparkles, RefreshCw } from "lucide-react";
import { toast } from "sonner";

type MethodRow = {
  key: string;
  label: string;
  asset: string;
  network: string;
  kind: "onchain" | "exchange";
  addressKey?: string;
  emoji: string;
  hint: string;
  secrets?: string[];
  enabled: boolean;
  address: string;
  hasSecrets: boolean;
  ready: boolean;
  iconId: string;
};

type CapturedEmoji = { id: string; emoji: string; seen_at: string };
type PaymentsState = { methods: MethodRow[]; capturedEmojis: CapturedEmoji[] };

export function PaymentsCard() {
  const getFn = useServerFn(getPaymentsConfig);
  const setFn = useServerFn(setPaymentMethod);
  const iconFn = useServerFn(setPaymentIcon);
  const testFn = useServerFn(testPaymentConnection);
  const qc = useQueryClient();

  const { data, isLoading, isFetching, refetch } = useQuery<PaymentsState>({
    queryKey: ["payments-config"],
    queryFn: () => getFn() as Promise<PaymentsState>,
  });

  const [addrs, setAddrs] = useState<Record<string, string>>({});
  const [testing, setTesting] = useState<string | null>(null);

  useEffect(() => {
    if (data?.methods) {
      const next: Record<string, string> = {};
      for (const m of data.methods) next[m.key] = m.address ?? "";
      setAddrs(next);
    }
  }, [data]);

  const mutation = useMutation({
    mutationFn: (vars: { key: string; enabled: boolean; address?: string }) => setFn({ data: vars }),
    onSuccess: (res) => {
      qc.setQueryData(["payments-config"], res);
      toast.success("Payment settings saved.");
    },
    onError: (e: any) => toast.error(e?.message ?? "Could not save."),
  });

  const iconMutation = useMutation({
    mutationFn: (vars: { key: string; iconId: string }) => iconFn({ data: vars }),
    onSuccess: (res) => {
      qc.setQueryData(["payments-config"], res);
      toast.success("Animated icon updated.");
    },
    onError: (e: any) => toast.error(e?.message ?? "Could not update icon."),
  });

  const runTest = async (key: string) => {
    setTesting(key);
    try {
      const res: any = await testFn({ data: { key } });
      if (res.ok) toast.success(`Connection OK — ${res.count} recent transfer(s) visible.`);
      else toast.error(res.error ?? "Connection failed.");
    } catch (e: any) {
      toast.error(e?.message ?? "Connection failed.");
    } finally {
      setTesting(null);
    }
  };

  if (isLoading) {
    return (
      <Card>
        <CardContent className="flex h-32 items-center justify-center text-muted-foreground">
          <Loader2 className="mr-2 h-5 w-5 animate-spin" /> Loading payment methods…
        </CardContent>
      </Card>
    );
  }

  const rows = data?.methods ?? [];
  const captured = data?.capturedEmojis ?? [];

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-lg">Payment methods</CardTitle>
        <CardDescription>
          Enable the methods you want to offer in the bot. Each one auto-confirms deposits by matching the
          exact amount the user sends. A method only appears in the bot once it is enabled and fully
          configured (address + any required API key). Use “Test” to confirm it works from the server.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="rounded-lg border border-dashed border-border bg-muted/40 p-3 text-xs text-muted-foreground">
          <p className="mb-1 font-medium text-foreground">Custom animated icons</p>
          <p>
            Want a different animated emoji in front of a method name? Send the custom (Premium) emoji to
            your bot in Telegram, hit <b>Refresh</b> below, then pick it from the <b>Animated icon</b>{" "}
            dropdown on that method. You can keep adding more — every emoji you send is captured here.
          </p>
          <Button
            variant="secondary"
            size="sm"
            className="mt-2"
            onClick={() => refetch()}
            disabled={isFetching}
          >
            <RefreshCw className={`mr-2 h-3.5 w-3.5 ${isFetching ? "animate-spin" : ""}`} />
            Refresh captured emoji ({captured.length})
          </Button>
        </div>

        {rows.map((m) => {
          const dirty = (addrs[m.key] ?? "") !== (m.address ?? "");
          const iconEmoji = m.iconId ? captured.find((c) => c.id === m.iconId)?.emoji : "";
          return (
            <div key={m.key} className="rounded-lg border border-border p-4 space-y-3">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <span className="relative text-lg">
                    {iconEmoji || m.emoji}
                  </span>
                  <div>
                    <div className="flex items-center gap-1 font-medium">
                      {m.label}
                      {m.iconId && <Sparkles className="h-3 w-3 text-primary" aria-label="animated icon set" />}
                    </div>
                    <div className="text-xs text-muted-foreground">{m.network}</div>
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  {m.ready ? (
                    <Badge className="gap-1 bg-emerald-600 text-white hover:bg-emerald-600">
                      <CheckCircle2 className="h-3 w-3" /> Live
                    </Badge>
                  ) : m.enabled ? (
                    <Badge variant="outline" className="gap-1 text-amber-500">
                      <AlertTriangle className="h-3 w-3" /> Needs setup
                    </Badge>
                  ) : (
                    <Badge variant="outline">Off</Badge>
                  )}
                  <Switch
                    checked={m.enabled}
                    onCheckedChange={(checked) =>
                      mutation.mutate({ key: m.key, enabled: checked, address: addrs[m.key] })
                    }
                  />
                </div>
              </div>

              <p className="text-xs text-muted-foreground">{m.hint}</p>

              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-medium text-muted-foreground">Animated icon:</span>
                <select
                  aria-label={`${m.label} animated icon`}
                  value={m.iconId ?? ""}
                  onChange={(e) => iconMutation.mutate({ key: m.key, iconId: e.target.value })}
                  disabled={iconMutation.isPending}
                  className="h-9 rounded-md border border-input bg-background px-2 text-sm"
                >
                  <option value="">Default ({m.emoji})</option>
                  {captured.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.emoji} {c.id}
                    </option>
                  ))}
                </select>
                {m.iconId && !captured.find((c) => c.id === m.iconId) && (
                  <span className="text-xs text-amber-500">Set (id {m.iconId})</span>
                )}
              </div>

              {m.addressKey && (
                <div className="flex flex-col gap-2 sm:flex-row">
                  <Input
                    value={addrs[m.key] ?? ""}
                    onChange={(e) => setAddrs((p) => ({ ...p, [m.key]: e.target.value }))}
                    placeholder={`${m.network} deposit address`}
                    className="font-mono text-sm"
                    spellCheck={false}
                  />
                  <Button
                    variant="secondary"
                    onClick={() => mutation.mutate({ key: m.key, enabled: m.enabled, address: addrs[m.key] })}
                    disabled={mutation.isPending || !dirty}
                  >
                    Save address
                  </Button>
                </div>
              )}

              {!m.hasSecrets && (
                <p className="text-xs text-amber-500">
                  ⚠️ Missing required API key{m.secrets && m.secrets.length > 1 ? "s" : ""}
                  {m.secrets ? `: ${m.secrets.join(", ")}` : ""}. Add it in Cloud → Secrets to enable this method.
                </p>
              )}

              <div>
                <Button variant="outline" size="sm" onClick={() => runTest(m.key)} disabled={testing === m.key}>
                  {testing === m.key && <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" />}
                  Test connection
                </Button>
              </div>
            </div>
          );
        })}
      </CardContent>
    </Card>
  );
}
