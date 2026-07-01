import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { getBotSettings, setEmojiStyle, setCustomEmojiMap, setMenuButtons, setWelcomeConfig, setMaintenanceMode, setAdminNotifyChatId, setStockBroadcast } from "@/lib/admin.functions";
import { Switch } from "@/components/ui/switch";
import { PaymentsCard } from "@/components/admin/PaymentsCard";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Loader2, Check, Copy, Sparkles, RefreshCw, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";

export const Route = createFileRoute("/_authenticated/admin/settings")({
  component: SettingsPage,
});

type EmojiStyle = "vibrant" | "minimal" | "monochrome" | "custom";

const STYLE_OPTIONS: {
  id: EmojiStyle;
  name: string;
  blurb: string;
  preview: string[];
}[] = [
  {
    id: "vibrant",
    name: "Vibrant",
    blurb: "Colorful, lively emojis on every menu and message.",
    preview: ["🛍️ Shop", "👛 Wallet", "💵 Deposit", "📦 My Orders", "🤝 Support"],
  },
  {
    id: "minimal",
    name: "Minimal",
    blurb: "Clean and calm — only a few flat emojis, no decorative ones.",
    preview: ["🛍 Shop", "💰 Wallet", "💳 Deposit", "📦 My Orders", "💬 Support"],
  },
  {
    id: "monochrome",
    name: "Monochrome",
    blurb: "Black & white text symbols only — no colored emoji.",
    preview: ["▸ Shop", "◈ Wallet", "+ Deposit", "▣ My Orders", "✉ Support"],
  },
  {
    id: "custom",
    name: "Custom (animated)",
    blurb: "Use your own Telegram Premium animated emoji in messages.",
    preview: ["✨ Shop", "💎 Wallet", "⚡ Deposit", "🎁 My Orders", "🤝 Support"],
  },
];

// Mirrors CUSTOM_EMOJI_SLOTS in emoji.server.ts (kept client-safe here).
const CUSTOM_EMOJI_SLOTS: { key: string; label: string; emoji: string }[] = [
  { key: "store", label: "Store", emoji: "🏪" },
  { key: "shop", label: "Shop", emoji: "🛍️" },
  { key: "cart", label: "Cart", emoji: "🛒" },
  { key: "wallet", label: "Wallet", emoji: "👛" },
  { key: "money", label: "Money", emoji: "💰" },
  { key: "deposit", label: "Cash / Deposit", emoji: "💵" },
  { key: "crypto", label: "Card / Crypto", emoji: "💳" },
  { key: "gem", label: "Gem", emoji: "💎" },
  { key: "orders", label: "Orders / Package", emoji: "📦" },
  { key: "support", label: "Support", emoji: "🤝" },
  { key: "sparkle", label: "Sparkle", emoji: "✨" },
  { key: "instant", label: "Lightning", emoji: "⚡" },
  { key: "party", label: "Party", emoji: "🎉" },
  { key: "gift", label: "Gift", emoji: "🎁" },
  { key: "success", label: "Success", emoji: "✅" },
  { key: "error", label: "Error", emoji: "❌" },
  { key: "warning", label: "Warning", emoji: "⚠️" },
  { key: "pending", label: "Pending", emoji: "⏳" },
  { key: "chart", label: "Chart", emoji: "📊" },
  { key: "up", label: "Up / Credit", emoji: "🟢" },
  { key: "down", label: "Down / Debit", emoji: "🔴" },
  { key: "invoice", label: "Invoice", emoji: "🧾" },
  { key: "home", label: "Home", emoji: "🏠" },
  { key: "back", label: "Back", emoji: "🔙" },
  { key: "point", label: "Pointer", emoji: "👉" },
  { key: "category", label: "Category", emoji: "🗂️" },
  { key: "blocked", label: "Blocked", emoji: "⛔" },
];

type CapturedEmoji = { id: string; emoji: string; seen_at: string };

// Main menu buttons the bot shows on /start (keep in sync with engine.server.ts).
type ButtonStyle = "primary" | "success" | "danger";
type MenuButtonsState = Record<
  string,
  { emoji: string; text: string; iconId?: string; style?: ButtonStyle }
>;

// Telegram only supports these 3 button colours (Bot API 9.4+).
const BUTTON_STYLE_OPTIONS: { value: ButtonStyle | ""; label: string }[] = [
  { value: "", label: "Default" },
  { value: "primary", label: "Blue" },
  { value: "success", label: "Green" },
  { value: "danger", label: "Red" },
];

// Tailwind classes used to mirror each Telegram colour in the live preview.
const STYLE_PREVIEW_CLASS: Record<ButtonStyle | "", string> = {
  "": "border-border bg-background",
  primary: "border-transparent bg-blue-600 text-white",
  success: "border-transparent bg-emerald-600 text-white",
  danger: "border-transparent bg-red-600 text-white",
};

const MENU_BUTTON_FIELDS: { key: string; hint: string }[] = [
  { key: "shop", hint: "Opens the product catalog" },
  { key: "wallet", hint: "Shows the user's balance" },
  { key: "deposit", hint: "Add funds via crypto" },
  { key: "orders", hint: "User's past orders" },
  { key: "support", hint: "Contact / help" },
];

const MENU_BUTTON_DEFAULTS: MenuButtonsState = {
  shop: { emoji: "🛍️", text: "Shop", style: "primary" },
  wallet: { emoji: "👛", text: "Wallet", style: "success" },
  deposit: { emoji: "💵", text: "Deposit", style: "primary" },
  orders: { emoji: "📦", text: "My Orders", style: "success" },
  support: { emoji: "🤝", text: "Support", style: "danger" },
};


// Welcome / home message shown on /start (keep in sync with emoji.server.ts).
type WelcomeFeature = { emoji: string; title: string; desc: string; iconId?: string };
type WelcomeState = { storeName: string; tagline: string; features: WelcomeFeature[] };

const WELCOME_DEFAULTS: WelcomeState = {
  storeName: "Our Digital Store",
  tagline:
    "We offer premium digital products at the best prices. Fast, secure, and fully automated delivery.",
  features: [
    { emoji: "🛍️", title: "Shop", desc: "Browse & buy products" },
    { emoji: "💵", title: "Deposit", desc: "Add funds to your wallet" },
    { emoji: "👤", title: "My Profile", desc: "Balance, orders & settings" },
    { emoji: "🆘", title: "Support", desc: "Get help" },
    { emoji: "⭐", title: "Refer & Earn", desc: "Invite friends & earn rewards" },
  ],
};



function SettingsPage() {
  const getFn = useServerFn(getBotSettings);
  const setStyleFn = useServerFn(setEmojiStyle);
  const setMapFn = useServerFn(setCustomEmojiMap);
  const setButtonsFn = useServerFn(setMenuButtons);
  const setWelcomeFn = useServerFn(setWelcomeConfig);
  const setMaintenanceFn = useServerFn(setMaintenanceMode);
  const setNotifyFn = useServerFn(setAdminNotifyChatId);
  const setStockBroadcastFn = useServerFn(setStockBroadcast);
  const qc = useQueryClient();

  const { data, isLoading, isFetching, refetch } = useQuery({
    queryKey: ["bot-settings"],
    queryFn: () => getFn(),
  });

  const [selected, setSelected] = useState<EmojiStyle>("vibrant");
  // Map keyed by base emoji char -> custom_emoji_id.
  const [emojiMap, setEmojiMap] = useState<Record<string, string>>({});
  const [menuButtons, setMenuButtonsState] = useState<MenuButtonsState>(MENU_BUTTON_DEFAULTS);
  const [welcome, setWelcome] = useState<WelcomeState>(WELCOME_DEFAULTS);
  const [maintenanceOn, setMaintenanceOn] = useState(false);
  const [maintenanceMsg, setMaintenanceMsg] = useState("");
  const [notifyChatId, setNotifyChatId] = useState("");
  const [restockOn, setRestockOn] = useState(false);
  const [restockTemplate, setRestockTemplate] = useState("");

  useEffect(() => {
    if (typeof data?.maintenanceMode === "boolean") setMaintenanceOn(data.maintenanceMode);
  }, [data?.maintenanceMode]);

  useEffect(() => {
    if (typeof data?.maintenanceMessage === "string") setMaintenanceMsg(data.maintenanceMessage);
  }, [data?.maintenanceMessage]);

  useEffect(() => {
    if (typeof data?.adminNotifyChatId === "string") setNotifyChatId(data.adminNotifyChatId);
  }, [data?.adminNotifyChatId]);

  useEffect(() => {
    if (typeof data?.stockBroadcastEnabled === "boolean") setRestockOn(data.stockBroadcastEnabled);
  }, [data?.stockBroadcastEnabled]);

  useEffect(() => {
    if (typeof data?.stockBroadcastTemplate === "string") setRestockTemplate(data.stockBroadcastTemplate);
  }, [data?.stockBroadcastTemplate]);

  useEffect(() => {
    if (data?.emojiStyle) setSelected(data.emojiStyle as EmojiStyle);
  }, [data?.emojiStyle]);

  useEffect(() => {
    if (data?.customEmojiMap) setEmojiMap(data.customEmojiMap as Record<string, string>);
  }, [data?.customEmojiMap]);

  useEffect(() => {
    if (data?.menuButtons) setMenuButtonsState(data.menuButtons as MenuButtonsState);
  }, [data?.menuButtons]);

  useEffect(() => {
    if (data?.welcomeConfig) setWelcome(data.welcomeConfig as WelcomeState);
  }, [data?.welcomeConfig]);


  const styleMutation = useMutation({
    mutationFn: (style: EmojiStyle) => setStyleFn({ data: { style } }),
    onSuccess: (res) => {
      qc.setQueryData(["bot-settings"], (prev: any) => ({ ...(prev ?? {}), ...res }));
      toast.success("Emoji style updated for all bot menus and messages.");
    },
    onError: (e: any) => toast.error(e?.message ?? "Could not save the setting."),
  });

  const mapMutation = useMutation({
    mutationFn: (map: Record<string, string>) => setMapFn({ data: { map } }),
    onSuccess: (res) => {
      qc.setQueryData(["bot-settings"], (prev: any) => ({ ...(prev ?? {}), ...res }));
      toast.success("Custom emoji mapping saved.");
    },
    onError: (e: any) => toast.error(e?.message ?? "Could not save the mapping."),
  });

  const buttonsMutation = useMutation({
    mutationFn: (buttons: MenuButtonsState) => setButtonsFn({ data: { buttons } }),
    onSuccess: (res) => {
      qc.setQueryData(["bot-settings"], (prev: any) => ({ ...(prev ?? {}), ...res }));
      toast.success("Menu buttons saved. They update in the bot within seconds.");
    },
    onError: (e: any) => toast.error(e?.message ?? "Could not save the buttons."),
  });

  const welcomeMutation = useMutation({
    mutationFn: (cfg: WelcomeState) => setWelcomeFn({ data: cfg }),
    onSuccess: (res) => {
      qc.setQueryData(["bot-settings"], (prev: any) => ({ ...(prev ?? {}), ...res }));
      toast.success("Welcome message saved. It updates in the bot within seconds.");
    },
    onError: (e: any) => toast.error(e?.message ?? "Could not save the welcome message."),
  });

  const maintenanceMutation = useMutation({
    mutationFn: (vars: { enabled: boolean; message?: string }) => setMaintenanceFn({ data: vars }),
    onSuccess: (res) => {
      qc.setQueryData(["bot-settings"], (prev: any) => ({ ...(prev ?? {}), ...res }));
      toast.success(
        res.maintenanceMode
          ? "Maintenance mode ON. The bot now replies with your note only."
          : "Maintenance mode OFF. The bot is live again.",
      );
    },
    onError: (e: any) => toast.error(e?.message ?? "Could not update maintenance mode."),
  });
  const notifyMutation = useMutation({
    mutationFn: (chatId: string) => setNotifyFn({ data: { chatId } }),
    onSuccess: (res) => {
      qc.setQueryData(["bot-settings"], (prev: any) => ({ ...(prev ?? {}), ...res }));
      setNotifyChatId(res.adminNotifyChatId);
      toast.success(
        res.adminNotifyChatId
          ? "Saved. You'll get a Telegram message on every deposit & order."
          : "Notifications turned off (no chat ID set).",
      );
    },
    onError: (e: any) => toast.error(e?.message ?? "Could not save the notification settings."),
  });

  const restockMutation = useMutation({
    mutationFn: (vars: { enabled: boolean; template?: string }) => setStockBroadcastFn({ data: vars }),
    onSuccess: (res) => {
      qc.setQueryData(["bot-settings"], (prev: any) => ({ ...(prev ?? {}), ...res }));
      setRestockOn(res.stockBroadcastEnabled);
      setRestockTemplate(res.stockBroadcastTemplate);
      toast.success(
        res.stockBroadcastEnabled
          ? "Saved. Adding stock will now auto-announce to all users."
          : "Auto-restock announcement turned off.",
      );
    },
    onError: (e: any) => toast.error(e?.message ?? "Could not save the restock announcement."),
  });






  const current = data?.emojiStyle as EmojiStyle | undefined;
  const captured = (data?.capturedEmojis ?? []) as CapturedEmoji[];


  const copyId = (id: string) => {
    navigator.clipboard?.writeText(id);
    toast.success("Emoji ID copied.");
  };

  if (isLoading) {
    return (
      <div className="flex h-64 items-center justify-center text-muted-foreground">
        <Loader2 className="mr-2 h-5 w-5 animate-spin" /> Loading…
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <Card className={maintenanceOn ? "border-amber-500/60" : undefined}>
        <CardHeader>
          <div className="flex items-center justify-between gap-4">
            <div>
              <CardTitle className="text-lg">Maintenance mode</CardTitle>
              <CardDescription>
                Temporarily stop the bot. While ON, every user message just gets your maintenance note —
                no products, payments, or orders.
              </CardDescription>
            </div>
            <Switch
              checked={maintenanceOn}
              onCheckedChange={(v) => {
                setMaintenanceOn(v);
                maintenanceMutation.mutate({ enabled: v, message: maintenanceMsg });
              }}
              disabled={maintenanceMutation.isPending}
              aria-label="Toggle maintenance mode"
            />
          </div>
        </CardHeader>
        <CardContent className="space-y-3">
          {maintenanceOn && (
            <div className="rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm text-amber-600 dark:text-amber-400">
              The bot is currently OFF for customers and showing the maintenance note below.
            </div>
          )}
          <div className="space-y-1">
            <label className="text-xs font-medium text-muted-foreground">Maintenance note</label>
            <Textarea
              value={maintenanceMsg}
              onChange={(e) => setMaintenanceMsg(e.target.value)}
              rows={3}
              placeholder="🛠️ The bot is currently under maintenance. We'll be back shortly. Thank you for your patience!"
            />
            <p className="text-xs text-muted-foreground">
              Leave empty to use the default note. Basic HTML (e.g. &lt;b&gt;bold&lt;/b&gt;) is supported.
            </p>
          </div>
          <Button
            variant="outline"
            size="sm"
            onClick={() => maintenanceMutation.mutate({ enabled: maintenanceOn, message: maintenanceMsg })}
            disabled={maintenanceMutation.isPending}
          >
            {maintenanceMutation.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Save note
          </Button>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-lg">Telegram notifications</CardTitle>
          <CardDescription>
            Get an instant Telegram message whenever a customer makes a successful deposit or order.
            Open your bot and send <code className="rounded bg-muted px-1">/id</code> to get your chat ID,
            then paste it below. Add several IDs separated by commas to notify multiple people.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="space-y-1">
            <label className="text-xs font-medium text-muted-foreground">Your Telegram chat ID(s)</label>
            <Input
              value={notifyChatId}
              onChange={(e) => setNotifyChatId(e.target.value)}
              placeholder="e.g. 123456789, 987654321"
              inputMode="numeric"
            />
            <p className="text-xs text-muted-foreground">Leave empty to turn notifications off.</p>
          </div>
          <Button
            variant="outline"
            size="sm"
            onClick={() => notifyMutation.mutate(notifyChatId)}
            disabled={notifyMutation.isPending}
          >
            {notifyMutation.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Save
          </Button>
        </CardContent>
      </Card>

      <Card className={restockOn ? "border-primary/50" : undefined}>
        <CardHeader>
          <div className="flex items-center justify-between gap-4">
            <div>
              <CardTitle className="text-lg">Auto restock announcement</CardTitle>
              <CardDescription>
                When ON, every time you add stock to a product the bot automatically sends this message
                to all users. Use the placeholders <code className="rounded bg-muted px-1">{"{product}"}</code>,{" "}
                <code className="rounded bg-muted px-1">{"{stock}"}</code> and{" "}
                <code className="rounded bg-muted px-1">{"{price}"}</code>. Basic HTML and your animated custom
                emoji (Bot Theme → Custom style) are supported.
              </CardDescription>
            </div>
            <Switch
              checked={restockOn}
              onCheckedChange={(v) => {
                setRestockOn(v);
                restockMutation.mutate({ enabled: v, template: restockTemplate });
              }}
              disabled={restockMutation.isPending}
              aria-label="Toggle auto restock announcement"
            />
          </div>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="space-y-1">
            <label className="text-xs font-medium text-muted-foreground">Announcement message</label>
            <Textarea
              value={restockTemplate}
              onChange={(e) => setRestockTemplate(e.target.value)}
              rows={6}
              maxLength={4000}
              placeholder={"🎉 Restock alert!\n\n📦 {product} is back — {stock} available.\n💵 {price}\n\n🛍️ Tap Shop to grab yours!"}
            />
            <p className="text-xs text-muted-foreground">
              Tip: type a Telegram <b>premium animated emoji</b> into your bot chat to capture it, then pick the
              <b> Custom</b> emoji style in Bot Theme — the matching emoji here will animate for everyone.
            </p>
          </div>
          <Button
            variant="outline"
            size="sm"
            onClick={() => restockMutation.mutate({ enabled: restockOn, template: restockTemplate })}
            disabled={restockMutation.isPending}
          >
            {restockMutation.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Save announcement
          </Button>
        </CardContent>
      </Card>

      <PaymentsCard />





      <div>
        <h1 className="text-2xl font-bold">Bot Theme</h1>
        <p className="text-sm text-muted-foreground">
          Choose the emoji style used across all bot menus and messages.
        </p>
      </div>


      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {STYLE_OPTIONS.map((opt) => {
          const isSelected = selected === opt.id;
          const isLive = current === opt.id;
          return (
            <Card
              key={opt.id}
              role="button"
              tabIndex={0}
              onClick={() => setSelected(opt.id)}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  setSelected(opt.id);
                }
              }}
              className={`cursor-pointer transition-colors ${
                isSelected ? "border-primary ring-1 ring-primary" : "hover:border-muted-foreground/40"
              }`}
            >
              <CardHeader className="pb-2">
                <div className="flex items-center justify-between">
                  <CardTitle className="text-base">{opt.name}</CardTitle>
                  {isLive && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-primary/15 px-2 py-0.5 text-xs text-primary">
                      <Check className="h-3 w-3" /> Active
                    </span>
                  )}
                </div>
                <CardDescription>{opt.blurb}</CardDescription>
              </CardHeader>
              <CardContent>
                <div className="space-y-1 rounded-md border border-border bg-muted/40 p-3 text-sm">
                  {opt.preview.map((line) => (
                    <div key={line} className="font-medium">
                      {line}
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>
          );
        })}
      </div>

      <div className="flex items-center gap-3">
        <Button
          onClick={() => styleMutation.mutate(selected)}
          disabled={styleMutation.isPending || selected === current}
        >
          {styleMutation.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
          {selected === current ? "Saved" : "Save theme"}
        </Button>
        {selected !== current && (
          <span className="text-sm text-muted-foreground">
            Switching to <b className="text-foreground">{selected}</b>
          </span>
        )}
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-lg">Welcome message</CardTitle>
          <CardDescription>
            The home message shown when a user opens the bot or taps <b>/start</b>. The user's name is
            inserted automatically. Feature lines appear in a quoted block, just like the example.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-5">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <label className="text-xs font-medium text-muted-foreground">Store name</label>
              <Input
                value={welcome.storeName}
                onChange={(e) => setWelcome((p) => ({ ...p, storeName: e.target.value }))}
                placeholder="e.g. Hemloo Store"
              />
            </div>
          </div>

          <div className="space-y-1">
            <label className="text-xs font-medium text-muted-foreground">Tagline / intro</label>
            <Textarea
              value={welcome.tagline}
              onChange={(e) => setWelcome((p) => ({ ...p, tagline: e.target.value }))}
              rows={2}
              placeholder="Short description shown under the greeting."
            />
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className="text-xs font-medium text-muted-foreground">
                Feature lines (quoted block)
              </label>
              <Button
                variant="outline"
                size="sm"
                disabled={welcome.features.length >= 10}
                onClick={() =>
                  setWelcome((p) => ({ ...p, features: [...p.features, { emoji: "", title: "", desc: "" }] }))
                }
              >
                <Plus className="mr-1 h-3.5 w-3.5" /> Add line
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">
              Set the <b>Icon</b> dropdown on a line to show a captured custom <b>animated</b> emoji in
              the quoted text (needs Telegram Premium on the bot owner; otherwise the plain emoji shows).
              Capture emojis by sending them to your bot, then switch the theme to Custom and refresh.
            </p>
            {welcome.features.map((f, i) => (
              <div key={i} className="flex flex-wrap items-center gap-2">
                <Input
                  aria-label={`feature ${i + 1} emoji`}
                  value={f.emoji}
                  onChange={(e) =>
                    setWelcome((p) => ({
                      ...p,
                      features: p.features.map((x, j) => (j === i ? { ...x, emoji: e.target.value } : x)),
                    }))
                  }
                  placeholder="emoji"
                  className="w-16 text-center text-lg"
                />
                <Input
                  aria-label={`feature ${i + 1} title`}
                  value={f.title}
                  onChange={(e) =>
                    setWelcome((p) => ({
                      ...p,
                      features: p.features.map((x, j) => (j === i ? { ...x, title: e.target.value } : x)),
                    }))
                  }
                  placeholder="Title"
                  className="w-32"
                />
                <Input
                  aria-label={`feature ${i + 1} description`}
                  value={f.desc}
                  onChange={(e) =>
                    setWelcome((p) => ({
                      ...p,
                      features: p.features.map((x, j) => (j === i ? { ...x, desc: e.target.value } : x)),
                    }))
                  }
                  placeholder="Description"
                  className="flex-1 min-w-[10rem]"
                />
                <select
                  aria-label={`feature ${i + 1} animated icon`}
                  value={f.iconId ?? ""}
                  onChange={(e) =>
                    setWelcome((p) => ({
                      ...p,
                      features: p.features.map((x, j) => (j === i ? { ...x, iconId: e.target.value } : x)),
                    }))
                  }
                  className="h-9 rounded-md border border-input bg-background px-2 text-sm"
                >
                  <option value="">Icon: none</option>
                  {captured.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.emoji} {c.id}
                    </option>
                  ))}
                </select>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={`remove feature ${i + 1}`}
                  onClick={() =>
                    setWelcome((p) => ({ ...p, features: p.features.filter((_, j) => j !== i) }))
                  }
                >
                  <Trash2 className="h-4 w-4 text-muted-foreground" />
                </Button>
              </div>
            ))}
          </div>

          <div>
            <p className="mb-2 text-xs font-medium text-muted-foreground">Live preview</p>
            <div className="space-y-3 rounded-md border border-border bg-muted/40 p-4 text-sm">
              <div className="font-semibold">🏪 Welcome to {welcome.storeName || "Our Digital Store"}! ✨</div>
              <div>
                Hey <b>Hemloo</b>! 👋
              </div>
              <div className="text-muted-foreground">{welcome.tagline}</div>
              {welcome.features.length > 0 && (
                <div className="border-l-2 border-primary/60 pl-3 space-y-0.5">
                  {welcome.features.map((f, i) => {
                    const icon = f.iconId
                      ? captured.find((c) => c.id === f.iconId)?.emoji ?? f.emoji
                      : f.emoji;
                    return (
                      <div key={i} className="flex items-center gap-1">
                        {icon && <span>{icon}</span>}
                        {f.iconId && <Sparkles className="h-3 w-3 text-primary" aria-label="animated" />}
                        <b>{f.title}</b>
                        {f.desc ? <span>— {f.desc}</span> : null}
                      </div>
                    );
                  })}
                </div>
              )}
              <div className="font-medium">👉 Choose an option below to continue!</div>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <Button onClick={() => welcomeMutation.mutate(welcome)} disabled={welcomeMutation.isPending}>
              {welcomeMutation.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Save welcome
            </Button>
            <Button
              variant="outline"
              onClick={() => setWelcome(WELCOME_DEFAULTS)}
              disabled={welcomeMutation.isPending}
            >
              Reset to defaults
            </Button>
          </div>
        </CardContent>
      </Card>



      <Card>
        <CardHeader>
          <CardTitle className="text-lg">Main menu buttons</CardTitle>
          <CardDescription>
            Change the emoji and label on each button shown when a user opens the bot. You can also set
            an <b>animated icon</b> per button (Telegram Bot API 9.4+).
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-5">
          <div className="rounded-md border border-primary/30 bg-primary/10 p-3 text-xs text-muted-foreground space-y-1">
            <p className="font-medium text-foreground">Animated button icons</p>
            <p>
              To show an animated icon on a button, first send those custom emoji to your bot in
              Telegram so they get captured (see the <b>Custom animated emoji</b> section — switch the
              theme to Custom to open it). Then pick a captured emoji in the <b>Icon</b> dropdown below.
            </p>
            <p>
              Icons only animate if the <b>bot owner has Telegram Premium</b> (or the bot owns a
              Fragment username). Otherwise the button shows its normal emoji.
            </p>
            <p>
              Use the <b>Colour</b> dropdown for a coloured button background. Telegram supports only
              three colours — <b>Blue</b>, <b>Green</b> and <b>Red</b> — plus the default. Products
              that are <b>out of stock</b> automatically turn red in the shop; in-stock items show
              blue.
            </p>
          </div>

          <div className="space-y-3">
            {MENU_BUTTON_FIELDS.map((f) => {
              const b = menuButtons[f.key] ?? MENU_BUTTON_DEFAULTS[f.key];
              return (
                <div key={f.key} className="flex flex-wrap items-center gap-3">
                  <Input
                    aria-label={`${f.key} emoji`}
                    value={b.emoji}
                    onChange={(e) =>
                      setMenuButtonsState((prev) => ({
                        ...prev,
                        [f.key]: { ...(prev[f.key] ?? MENU_BUTTON_DEFAULTS[f.key]), emoji: e.target.value },
                      }))
                    }
                    placeholder="emoji"
                    className="w-16 text-center text-lg"
                  />
                  <Input
                    aria-label={`${f.key} label`}
                    value={b.text}
                    onChange={(e) =>
                      setMenuButtonsState((prev) => ({
                        ...prev,
                        [f.key]: { ...(prev[f.key] ?? MENU_BUTTON_DEFAULTS[f.key]), text: e.target.value },
                      }))
                    }
                    placeholder="Button label"
                    className="flex-1 min-w-[8rem]"
                  />
                  <select
                    aria-label={`${f.key} animated icon`}
                    value={b.iconId ?? ""}
                    onChange={(e) =>
                      setMenuButtonsState((prev) => ({
                        ...prev,
                        [f.key]: { ...(prev[f.key] ?? MENU_BUTTON_DEFAULTS[f.key]), iconId: e.target.value },
                      }))
                    }
                    className="h-9 rounded-md border border-input bg-background px-2 text-sm"
                  >
                    <option value="">Icon: none</option>
                    {captured.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.emoji} {c.id}
                      </option>
                    ))}
                  </select>
                  <select
                    aria-label={`${f.key} colour`}
                    value={b.style ?? ""}
                    onChange={(e) =>
                      setMenuButtonsState((prev) => ({
                        ...prev,
                        [f.key]: {
                          ...(prev[f.key] ?? MENU_BUTTON_DEFAULTS[f.key]),
                          style: (e.target.value || undefined) as ButtonStyle | undefined,
                        },
                      }))
                    }
                    className="h-9 rounded-md border border-input bg-background px-2 text-sm"
                  >
                    {BUTTON_STYLE_OPTIONS.map((o) => (
                      <option key={o.value} value={o.value}>
                        Colour: {o.label}
                      </option>
                    ))}
                  </select>
                  <span className="hidden w-40 shrink-0 text-xs text-muted-foreground lg:block">
                    {f.hint}
                  </span>
                </div>
              );
            })}
          </div>

          <div>
            <p className="mb-2 text-xs font-medium text-muted-foreground">Live preview</p>
            <div className="grid grid-cols-2 gap-2 rounded-md border border-border bg-muted/40 p-3">
              {MENU_BUTTON_FIELDS.map((f, i) => {
                const b = menuButtons[f.key] ?? MENU_BUTTON_DEFAULTS[f.key];
                const icon = b.iconId
                  ? captured.find((c) => c.id === b.iconId)?.emoji ?? b.emoji
                  : b.emoji;
                return (
                  <div
                    key={f.key}
                    className={`flex items-center justify-center gap-1.5 rounded-md border px-3 py-2 text-center text-sm font-medium ${
                      STYLE_PREVIEW_CLASS[b.style ?? ""]
                    } ${i === MENU_BUTTON_FIELDS.length - 1 ? "col-span-2" : ""}`}
                  >
                    <span>{icon}</span>
                    {b.iconId && (
                      <Sparkles className="h-3 w-3" aria-label="animated" />
                    )}
                    <span>{b.text}</span>
                  </div>
                );
              })}
            </div>
          </div>


          <div className="flex items-center gap-3">
            <Button
              onClick={() => buttonsMutation.mutate(menuButtons)}
              disabled={buttonsMutation.isPending}
            >
              {buttonsMutation.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Save buttons
            </Button>
            <Button
              variant="outline"
              onClick={() => setMenuButtonsState(MENU_BUTTON_DEFAULTS)}
              disabled={buttonsMutation.isPending}
            >
              Reset to defaults
            </Button>
          </div>
        </CardContent>
      </Card>


      {selected === "custom" && (
        <Card>
          <CardHeader>
            <div className="flex items-center gap-2">
              <Sparkles className="h-5 w-5 text-primary" />
              <CardTitle className="text-lg">Custom animated emoji</CardTitle>
            </div>
            <CardDescription>
              Replace the bot's emojis with your own Telegram Premium animated emoji.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-6">
            <div className="rounded-md border border-amber-500/30 bg-amber-500/10 p-3 text-sm text-amber-200/90 space-y-2">
              <p className="font-medium">How it works</p>
              <ol className="list-decimal space-y-1 pl-5">
                <li>
                  The <b>bot owner's Telegram account must have Premium</b> (or the bot must own a
                  Fragment username). Otherwise Telegram shows the plain emoji instead of the animated
                  one.
                </li>
                <li>
                  In Telegram, open a chat with your bot and <b>send the custom emoji</b> you want to use
                  (one message can contain several).
                </li>
                <li>
                  Come back here, hit <b>Refresh</b>, and the captured emoji appear below. Copy an ID
                  into the matching slot, then <b>Save mapping</b>.
                </li>
              </ol>
              <p className="text-xs opacity-80">
                Note: animated emoji render inside message text, and (Bot API 9.4+) as an icon on menu
                buttons — set those in the <b>Main menu buttons</b> section above using the Icon
                dropdown.
              </p>
            </div>

            <div>
              <div className="mb-2 flex items-center justify-between">
                <h3 className="text-sm font-semibold">Captured from your bot</h3>
                <Button variant="outline" size="sm" onClick={() => refetch()} disabled={isFetching}>
                  {isFetching ? (
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  ) : (
                    <RefreshCw className="mr-2 h-4 w-4" />
                  )}
                  Refresh
                </Button>
              </div>
              {captured.length === 0 ? (
                <p className="rounded-md border border-dashed border-border p-4 text-sm text-muted-foreground">
                  No custom emoji captured yet. Send some to your bot in Telegram, then refresh.
                </p>
              ) : (
                <div className="flex flex-wrap gap-2">
                  {captured.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => copyId(c.id)}
                      title={`Copy ID ${c.id}`}
                      className="inline-flex items-center gap-2 rounded-md border border-border bg-muted/40 px-2.5 py-1.5 text-sm hover:border-primary/50"
                    >
                      <span className="text-base">{c.emoji}</span>
                      <span className="font-mono text-xs text-muted-foreground">{c.id}</span>
                      <Copy className="h-3.5 w-3.5 text-muted-foreground" />
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div>
              <h3 className="mb-2 text-sm font-semibold">Assign emoji to menus</h3>
              <div className="grid gap-3 sm:grid-cols-2">
                {CUSTOM_EMOJI_SLOTS.map((slot) => (
                  <div key={slot.key} className="flex items-center gap-2">
                    <span className="w-7 text-center text-lg">{slot.emoji}</span>
                    <span className="w-28 shrink-0 text-xs text-muted-foreground">{slot.label}</span>
                    <Input
                      inputMode="numeric"
                      placeholder="custom emoji ID"
                      value={emojiMap[slot.emoji] ?? ""}
                      onChange={(e) =>
                        setEmojiMap((prev) => ({
                          ...prev,
                          [slot.emoji]: e.target.value.replace(/[^0-9]/g, ""),
                        }))
                      }
                      className="font-mono text-xs"
                    />
                  </div>
                ))}
              </div>
            </div>

            <div className="flex items-center gap-3">
              <Button onClick={() => mapMutation.mutate(emojiMap)} disabled={mapMutation.isPending}>
                {mapMutation.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                Save mapping
              </Button>
              {current !== "custom" && (
                <span className="text-sm text-muted-foreground">
                  Tip: also save the <b className="text-foreground">Custom</b> theme above to make it
                  live.
                </span>
              )}
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
