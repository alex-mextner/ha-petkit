export interface EntityState {
  entity_id: string;
  state: string;
  attributes: Record<string, any>;
  last_changed?: string;
  last_updated?: string;
}
export interface RegistryEntity {
  entity_id: string;
  device_id: string | null;
  platform: string;
  translation_key?: string;
  entity_category?: string | null;
  disabled_by?: string | null;
}
export interface RegistryDevice {
  id: string;
  name?: string;
  name_by_user?: string | null;
  model?: string | null;
  sw_version?: string | null;
  identifiers?: [string, string][];
}
export interface Hass {
  states: Record<string, EntityState>;
  entities?: Record<string, RegistryEntity>;
  devices?: Record<string, RegistryDevice>;
  connected?: boolean;
  locale?: { language?: string };
  language?: string;
  user?: { id: string; is_admin?: boolean; is_owner?: boolean };
  callService(domain: string, service: string, data?: Record<string, unknown>): Promise<unknown>;
  formatEntityState?(state: EntityState): string;
}
export interface CardConfig {
  type?: string;
  device_id: string;
  title?: string;
  show_diagnostics?: boolean;
  read_only?: boolean;
  alerts?: {
    connection?: string;
    voice_enabled?: string;
    voice_volume?: string;
    voice_hours?: string;
  };
}
export interface DeviceEntity {
  id: string;
  key: string;
  domain: string;
  category?: string | null;
  state?: EntityState;
}
export interface DeviceUnit {
  id: string;
  name: string;
  model: string;
  firmware?: string | null;
  entities: DeviceEntity[];
  byKey: Map<string, DeviceEntity>;
}
export type ServiceAction = {
  domain: string;
  service: string;
  data: Record<string, unknown>;
};
declare global {
  interface Window {
    customCards?: { type: string; name: string; description: string; preview?: boolean }[];
  }
}
