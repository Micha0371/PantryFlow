
export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]

export type Database = {
  
  "public": {
          Tables: {
            "account_deletion_admission": {
                  Row: {
                    "id": number,"paused": boolean
                  }
                  ComputedFields: never
                  Insert: {
                    "id": number,"paused"?: boolean
                  }
                  Update: {
                    "id"?: number,"paused"?: boolean
                  }
                  Relationships: [
                    
                  ]
                },"account_deletion_requests": {
                  Row: {
                    "attempts": number,"attempts_window_start": string | null,"request_id": string,"started_at": string,"state": string,"ticket": string | null,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "attempts"?: number,"attempts_window_start"?: string | null,"request_id": string,"started_at": string,"state": string,"ticket"?: string | null,"user_id": string
                  }
                  Update: {
                    "attempts"?: number,"attempts_window_start"?: string | null,"request_id"?: string,"started_at"?: string,"state"?: string,"ticket"?: string | null,"user_id"?: string
                  }
                  Relationships: [
                    
                  ]
                },"pantry_household_members": {
                  Row: {
                    "household_id": string,"id": string,"joined_at": string,"role": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "household_id": string,"id"?: string,"joined_at"?: string,"role"?: string,"user_id": string
                  }
                  Update: {
                    "household_id"?: string,"id"?: string,"joined_at"?: string,"role"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "pantry_household_members_household_id_fkey"
      columns: ["household_id"]
isOneToOne: false
      referencedRelation: "pantry_households"
      referencedColumns: ["id"]
    }
                  ]
                },"pantry_households": {
                  Row: {
                    "created_at": string,"id": string,"name": string,"owner_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"id"?: string,"name"?: string,"owner_id": string
                  }
                  Update: {
                    "created_at"?: string,"id"?: string,"name"?: string,"owner_id"?: string
                  }
                  Relationships: [
                    
                  ]
                },"pantry_items": {
                  Row: {
                    "category": string,"created_at": string,"created_by": string | null,"household_id": string,"id": string,"location": string,"name": string,"status": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "category"?: string,"created_at"?: string,"created_by"?: string | null,"household_id": string,"id"?: string,"location"?: string,"name": string,"status"?: string,"updated_at"?: string
                  }
                  Update: {
                    "category"?: string,"created_at"?: string,"created_by"?: string | null,"household_id"?: string,"id"?: string,"location"?: string,"name"?: string,"status"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "pantry_items_household_id_fkey"
      columns: ["household_id"]
isOneToOne: false
      referencedRelation: "pantry_households"
      referencedColumns: ["id"]
    }
                  ]
                },"pantry_shopping_items": {
                  Row: {
                    "category": string | null,"completed_at": string | null,"created_at": string,"created_by": string | null,"household_id": string,"id": string,"is_checked": boolean,"name": string,"note": string | null,"pantry_item_id": string | null,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "category"?: string | null,"completed_at"?: string | null,"created_at"?: string,"created_by"?: string | null,"household_id": string,"id"?: string,"is_checked"?: boolean,"name": string,"note"?: string | null,"pantry_item_id"?: string | null,"updated_at"?: string
                  }
                  Update: {
                    "category"?: string | null,"completed_at"?: string | null,"created_at"?: string,"created_by"?: string | null,"household_id"?: string,"id"?: string,"is_checked"?: boolean,"name"?: string,"note"?: string | null,"pantry_item_id"?: string | null,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "pantry_shopping_items_household_id_fkey"
      columns: ["household_id"]
isOneToOne: false
      referencedRelation: "pantry_households"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "shopping_pantry_same_household_fkey"
      columns: ["household_id","pantry_item_id"]
isOneToOne: false
      referencedRelation: "pantry_items"
      referencedColumns: ["household_id","id"]
    }
                  ]
                },"profiles": {
                  Row: {
                    "created_at": string,"id": string,"is_premium": boolean,"language": string,"name": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"id": string,"is_premium"?: boolean,"language"?: string,"name"?: string,"updated_at"?: string
                  }
                  Update: {
                    "created_at"?: string,"id"?: string,"is_premium"?: boolean,"language"?: string,"name"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    
                  ]
                }
          }
          Views: {
            [_ in never]: never
          }
          Functions: {
            "pantry_trim_item_name":
{ Args: { "value": string }; Returns: string
                           },
"pf_delete_own_account":
{ Args: { "p_call": string,"p_request": string,"p_user": string }; Returns: string
                           },
"pf_deletion_admit":
{ Args: { "p_call": string,"p_ticket": string,"p_user": string }; Returns: string
                           },
"pf_deletion_call_claim":
{ Args: { "p_user": string }; Returns: {
              "call_id": string,"expires_at": string,"kind": string
            }[]
                           },
"pf_deletion_call_release":
{ Args: { "p_call": string,"p_user": string }; Returns: string
                           },
"pf_deletion_eligibility":
{ Args: { "p_call": string,"p_user": string }; Returns: string
                           },
"pf_deletion_fence":
{ Args: { "p_call": string,"p_user": string }; Returns: string
                           },
"pf_deletion_fence_own":
{ Args: { "p_request": string,"p_user": string }; Returns: string
                           },
"pf_deletion_issue_ticket":
{ Args: { "p_call": string,"p_user": string }; Returns: {
              "previous": string,"ticket": string
            }[]
                           },
"pf_deletion_operator_fence":
{ Args: { "p_user": string }; Returns: string
                           }
          }
          Enums: {
            [_ in never]: never
          }
          CompositeTypes: {
            [_ in never]: never
          }
        }
}

type DatabaseWithoutInternals = Omit<Database, '__InternalSupabase'>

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
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
  ? (DefaultSchema["Tables"] & DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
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
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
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
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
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
    : never = never
> = DefaultSchemaEnumNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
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
    : never = never
> = PublicCompositeTypeNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
  ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
  : never

export const Constants = {
  "public": {
          Enums: {
            
          }
        }
} as const
