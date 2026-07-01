import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { broadcastMessage } from "@/lib/admin.functions";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Loader2, Send } from "lucide-react";
import { toast } from "sonner";

export const Route = createFileRoute("/_authenticated/admin/broadcast")({
  component: BroadcastPage,
});

function BroadcastPage() {
  const broadcastFn = useServerFn(broadcastMessage);
  const [text, setText] = useState("");
  const [includeBlocked, setIncludeBlocked] = useState(false);
  const [lastResult, setLastResult] = useState<{ total: number; sent: number; failed: number } | null>(null);

  const mutation = useMutation({
    mutationFn: (vars: { text: string; includeBlocked: boolean }) => broadcastFn({ data: vars }),
    onSuccess: (res) => {
      setLastResult(res);
      toast.success(`Sent to ${res.sent} of ${res.total} users${res.failed ? ` (${res.failed} failed)` : ""}.`);
      setText("");
    },
    onError: (e: any) => toast.error(e?.message ?? "Could not send the broadcast."),
  });

  const send = () => {
    if (!text.trim()) {
      toast.error("Write a message first.");
      return;
    }
    if (!confirm("Send this message to all bot users now?")) return;
    mutation.mutate({ text: text.trim(), includeBlocked });
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">Broadcast</h1>
        <p className="text-sm text-muted-foreground">
          Send a message to every bot user. It is delivered inside the bot chat instantly.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-lg">Compose message</CardTitle>
          <CardDescription>
            Basic HTML is supported: &lt;b&gt;bold&lt;/b&gt;, &lt;i&gt;italic&lt;/i&gt;, &lt;a href="..."&gt;link&lt;/a&gt;,
            &lt;code&gt;code&lt;/code&gt;.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <Textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            rows={6}
            maxLength={4000}
            placeholder="Type the announcement you want every user to receive…"
          />
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span>{text.length}/4000</span>
          </div>

          <div className="flex items-center justify-between rounded-md border border-border px-3 py-2">
            <div>
              <p className="text-sm font-medium">Include blocked users</p>
              <p className="text-xs text-muted-foreground">By default, restricted users are skipped.</p>
            </div>
            <Switch checked={includeBlocked} onCheckedChange={setIncludeBlocked} aria-label="Include blocked users" />
          </div>

          <Button onClick={send} disabled={mutation.isPending}>
            {mutation.isPending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Send className="mr-2 h-4 w-4" />}
            Send to all users
          </Button>

          {lastResult && (
            <div className="rounded-md border border-border bg-muted/40 px-3 py-2 text-sm">
              Last broadcast: delivered to <b>{lastResult.sent}</b> of <b>{lastResult.total}</b> users
              {lastResult.failed > 0 && <> · <span className="text-destructive">{lastResult.failed} failed</span></>}.
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
