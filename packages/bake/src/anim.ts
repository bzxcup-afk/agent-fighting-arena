export interface AnimMeta {
  fps: 60;
  skeleton: string;
  blender: string;
  defaultBody: boolean;
  defaults: string[];
  parts: number;
  actions: Record<string, { start: number; end: number; markers: Record<string, number> }>;
}
