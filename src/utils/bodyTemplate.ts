/** Replace `{{name}}` placeholders in a request body template. */
export function applyBodyTemplate(
  template: string,
  values: Record<string, string | number>
): string {
  let out = template;
  for (const [name, value] of Object.entries(values)) {
    out = out.split(`{{${name}}}`).join(String(value));
  }
  return out;
}
