export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.5"
  }
  public: {
    Tables: {
      binance_deposits: {
        Row: {
          amount: number
          coin: string
          created_at: string
          matched_payment_id: string | null
          network: string | null
          raw: Json | null
          tx_id: string
        }
        Insert: {
          amount: number
          coin?: string
          created_at?: string
          matched_payment_id?: string | null
          network?: string | null
          raw?: Json | null
          tx_id: string
        }
        Update: {
          amount?: number
          coin?: string
          created_at?: string
          matched_payment_id?: string | null
          network?: string | null
          raw?: Json | null
          tx_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "binance_deposits_matched_payment_id_fkey"
            columns: ["matched_payment_id"]
            isOneToOne: false
            referencedRelation: "payments"
            referencedColumns: ["id"]
          },
        ]
      }
      bot_settings: {
        Row: {
          key: string
          updated_at: string
          value: string
        }
        Insert: {
          key: string
          updated_at?: string
          value: string
        }
        Update: {
          key?: string
          updated_at?: string
          value?: string
        }
        Relationships: []
      }
      bot_users: {
        Row: {
          balance_usd: number
          created_at: string
          first_name: string | null
          id: string
          is_blocked: boolean
          state: Json | null
          telegram_id: number
          updated_at: string
          username: string | null
        }
        Insert: {
          balance_usd?: number
          created_at?: string
          first_name?: string | null
          id?: string
          is_blocked?: boolean
          state?: Json | null
          telegram_id: number
          updated_at?: string
          username?: string | null
        }
        Update: {
          balance_usd?: number
          created_at?: string
          first_name?: string | null
          id?: string
          is_blocked?: boolean
          state?: Json | null
          telegram_id?: number
          updated_at?: string
          username?: string | null
        }
        Relationships: []
      }
      categories: {
        Row: {
          created_at: string
          description: string | null
          id: string
          is_active: boolean
          name: string
          sort_order: number
        }
        Insert: {
          created_at?: string
          description?: string | null
          id?: string
          is_active?: boolean
          name: string
          sort_order?: number
        }
        Update: {
          created_at?: string
          description?: string | null
          id?: string
          is_active?: boolean
          name?: string
          sort_order?: number
        }
        Relationships: []
      }
      orders: {
        Row: {
          amount_usd: number
          created_at: string
          delivered_payload: string | null
          id: string
          method: string | null
          payment_method: string | null
          product_id: string | null
          product_title: string
          quantity: number
          status: Database["public"]["Enums"]["order_status"]
          stock_item_id: string | null
          updated_at: string
          user_id: string
        }
        Insert: {
          amount_usd: number
          created_at?: string
          delivered_payload?: string | null
          id?: string
          method?: string | null
          payment_method?: string | null
          product_id?: string | null
          product_title: string
          quantity?: number
          status?: Database["public"]["Enums"]["order_status"]
          stock_item_id?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          amount_usd?: number
          created_at?: string
          delivered_payload?: string | null
          id?: string
          method?: string | null
          payment_method?: string | null
          product_id?: string | null
          product_title?: string
          quantity?: number
          status?: Database["public"]["Enums"]["order_status"]
          stock_item_id?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "orders_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "orders_stock_item_id_fkey"
            columns: ["stock_item_id"]
            isOneToOne: false
            referencedRelation: "stock_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "orders_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "bot_users"
            referencedColumns: ["id"]
          },
        ]
      }
      payments: {
        Row: {
          amount_usd: number
          asset: string | null
          asset_amount: number | null
          created_at: string
          id: string
          kind: Database["public"]["Enums"]["payment_kind"]
          merchant_trade_no: string
          method: string | null
          order_id: string | null
          provider: string
          provider_order_id: string | null
          raw: Json | null
          status: Database["public"]["Enums"]["payment_status"]
          updated_at: string
          user_id: string
        }
        Insert: {
          amount_usd: number
          asset?: string | null
          asset_amount?: number | null
          created_at?: string
          id?: string
          kind: Database["public"]["Enums"]["payment_kind"]
          merchant_trade_no: string
          method?: string | null
          order_id?: string | null
          provider?: string
          provider_order_id?: string | null
          raw?: Json | null
          status?: Database["public"]["Enums"]["payment_status"]
          updated_at?: string
          user_id: string
        }
        Update: {
          amount_usd?: number
          asset?: string | null
          asset_amount?: number | null
          created_at?: string
          id?: string
          kind?: Database["public"]["Enums"]["payment_kind"]
          merchant_trade_no?: string
          method?: string | null
          order_id?: string | null
          provider?: string
          provider_order_id?: string | null
          raw?: Json | null
          status?: Database["public"]["Enums"]["payment_status"]
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "payments_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payments_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "bot_users"
            referencedColumns: ["id"]
          },
        ]
      }
      products: {
        Row: {
          category_id: string | null
          created_at: string
          description: string | null
          icon_id: string | null
          id: string
          is_active: boolean
          manual_delivery: boolean
          manual_stock: number
          note: string | null
          price_usd: number
          product_type: Database["public"]["Enums"]["product_type"]
          sort_order: number
          subscription_days: number | null
          title: string
          updated_at: string
          warranty: string | null
        }
        Insert: {
          category_id?: string | null
          created_at?: string
          description?: string | null
          icon_id?: string | null
          id?: string
          is_active?: boolean
          manual_delivery?: boolean
          manual_stock?: number
          note?: string | null
          price_usd: number
          product_type?: Database["public"]["Enums"]["product_type"]
          sort_order?: number
          subscription_days?: number | null
          title: string
          updated_at?: string
          warranty?: string | null
        }
        Update: {
          category_id?: string | null
          created_at?: string
          description?: string | null
          icon_id?: string | null
          id?: string
          is_active?: boolean
          manual_delivery?: boolean
          manual_stock?: number
          note?: string | null
          price_usd?: number
          product_type?: Database["public"]["Enums"]["product_type"]
          sort_order?: number
          subscription_days?: number | null
          title?: string
          updated_at?: string
          warranty?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "products_category_id_fkey"
            columns: ["category_id"]
            isOneToOne: false
            referencedRelation: "categories"
            referencedColumns: ["id"]
          },
        ]
      }
      reseller_orders: {
        Row: {
          amount_usd: number
          created_at: string
          delivered_payload: string | null
          id: string
          product_id: string | null
          product_title: string
          quantity: number
          reseller_id: string
          status: string
        }
        Insert: {
          amount_usd: number
          created_at?: string
          delivered_payload?: string | null
          id?: string
          product_id?: string | null
          product_title: string
          quantity?: number
          reseller_id: string
          status?: string
        }
        Update: {
          amount_usd?: number
          created_at?: string
          delivered_payload?: string | null
          id?: string
          product_id?: string | null
          product_title?: string
          quantity?: number
          reseller_id?: string
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "reseller_orders_reseller_id_fkey"
            columns: ["reseller_id"]
            isOneToOne: false
            referencedRelation: "resellers"
            referencedColumns: ["id"]
          },
        ]
      }
      reseller_transactions: {
        Row: {
          amount_usd: number
          balance_after: number
          created_at: string
          id: string
          reference: string | null
          reseller_id: string
          type: Database["public"]["Enums"]["tx_type"]
        }
        Insert: {
          amount_usd: number
          balance_after: number
          created_at?: string
          id?: string
          reference?: string | null
          reseller_id: string
          type: Database["public"]["Enums"]["tx_type"]
        }
        Update: {
          amount_usd?: number
          balance_after?: number
          created_at?: string
          id?: string
          reference?: string | null
          reseller_id?: string
          type?: Database["public"]["Enums"]["tx_type"]
        }
        Relationships: [
          {
            foreignKeyName: "reseller_transactions_reseller_id_fkey"
            columns: ["reseller_id"]
            isOneToOne: false
            referencedRelation: "resellers"
            referencedColumns: ["id"]
          },
        ]
      }
      resellers: {
        Row: {
          api_key_hash: string
          api_key_prefix: string
          balance_usd: number
          created_at: string
          id: string
          is_active: boolean
          name: string
          updated_at: string
        }
        Insert: {
          api_key_hash: string
          api_key_prefix: string
          balance_usd?: number
          created_at?: string
          id?: string
          is_active?: boolean
          name: string
          updated_at?: string
        }
        Update: {
          api_key_hash?: string
          api_key_prefix?: string
          balance_usd?: number
          created_at?: string
          id?: string
          is_active?: boolean
          name?: string
          updated_at?: string
        }
        Relationships: []
      }
      stock_items: {
        Row: {
          buyer_id: string | null
          created_at: string
          id: string
          payload: string
          product_id: string
          sold_at: string | null
          status: Database["public"]["Enums"]["stock_status"]
        }
        Insert: {
          buyer_id?: string | null
          created_at?: string
          id?: string
          payload: string
          product_id: string
          sold_at?: string | null
          status?: Database["public"]["Enums"]["stock_status"]
        }
        Update: {
          buyer_id?: string | null
          created_at?: string
          id?: string
          payload?: string
          product_id?: string
          sold_at?: string | null
          status?: Database["public"]["Enums"]["stock_status"]
        }
        Relationships: [
          {
            foreignKeyName: "stock_items_buyer_id_fkey"
            columns: ["buyer_id"]
            isOneToOne: false
            referencedRelation: "bot_users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stock_items_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
        ]
      }
      user_roles: {
        Row: {
          created_at: string
          id: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Insert: {
          created_at?: string
          id?: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          role?: Database["public"]["Enums"]["app_role"]
          user_id?: string
        }
        Relationships: []
      }
      wallet_transactions: {
        Row: {
          amount_usd: number
          balance_after: number
          created_at: string
          id: string
          reference: string | null
          type: Database["public"]["Enums"]["tx_type"]
          user_id: string
        }
        Insert: {
          amount_usd: number
          balance_after: number
          created_at?: string
          id?: string
          reference?: string | null
          type: Database["public"]["Enums"]["tx_type"]
          user_id: string
        }
        Update: {
          amount_usd?: number
          balance_after?: number
          created_at?: string
          id?: string
          reference?: string | null
          type?: Database["public"]["Enums"]["tx_type"]
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "wallet_transactions_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "bot_users"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      claim_first_admin: { Args: { _user_id: string }; Returns: boolean }
      claim_stock_item: {
        Args: { p_buyer_id: string; p_product_id: string }
        Returns: {
          buyer_id: string | null
          created_at: string
          id: string
          payload: string
          product_id: string
          sold_at: string | null
          status: Database["public"]["Enums"]["stock_status"]
        }
        SetofOptions: {
          from: "*"
          to: "stock_items"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      credit_balance: {
        Args: {
          p_amount: number
          p_reference: string
          p_type: Database["public"]["Enums"]["tx_type"]
          p_user_id: string
        }
        Returns: number
      }
      fulfill_crypto_order: { Args: { p_order_id: string }; Returns: Json }
      fulfill_manual_order: {
        Args: { p_order_id: string; p_payload: string }
        Returns: Json
      }
      purchase_from_balance: {
        Args: { p_product_id: string; p_user_id: string }
        Returns: Json
      }
      purchase_from_balance_qty: {
        Args: { p_product_id: string; p_qty: number; p_user_id: string }
        Returns: Json
      }
      purchase_manual_from_balance: {
        Args: { p_product_id: string; p_qty: number; p_user_id: string }
        Returns: Json
      }
      reseller_purchase: {
        Args: { p_product_id: string; p_qty: number; p_reseller_id: string }
        Returns: Json
      }
      reseller_topup: {
        Args: { p_amount: number; p_reference: string; p_reseller_id: string }
        Returns: number
      }
      reserve_manual_order: { Args: { p_order_id: string }; Returns: Json }
    }
    Enums: {
      app_role: "admin"
      order_status: "pending" | "paid" | "delivered" | "cancelled"
      payment_kind: "topup" | "order"
      payment_status: "pending" | "paid" | "expired" | "cancelled"
      product_type: "account" | "key" | "code" | "subscription"
      stock_status: "available" | "reserved" | "sold"
      tx_type: "topup" | "purchase" | "admin_adjust" | "refund"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {
      app_role: ["admin"],
      order_status: ["pending", "paid", "delivered", "cancelled"],
      payment_kind: ["topup", "order"],
      payment_status: ["pending", "paid", "expired", "cancelled"],
      product_type: ["account", "key", "code", "subscription"],
      stock_status: ["available", "reserved", "sold"],
      tx_type: ["topup", "purchase", "admin_adjust", "refund"],
    },
  },
} as const
