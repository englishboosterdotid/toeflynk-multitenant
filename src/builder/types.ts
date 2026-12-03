export type FieldType =
  | 'text'
  | 'textarea'
  | 'number'
  | 'color'
  | 'select'
  | 'image'
  | 'imageList'
  | 'list'

export interface FieldDef {
  key: string
  label: string
  type: FieldType
  options?: { value: string; label: string }[]
  itemFields?: FieldDef[]
  min?: number
  max?: number
  placeholder?: string
}
