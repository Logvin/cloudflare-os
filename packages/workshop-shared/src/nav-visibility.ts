/**
 * The left-sidebar sections a user can hide from their own menu (Profile → Visibility). Hiding one
 * only takes it out of the menu: its pages still open by URL.
 */
export type NavSection = "blueprints" | "outputs" | "explore";

/** Every hideable section, in menu order. */
export const NAV_SECTIONS: readonly NavSection[] = ["blueprints", "outputs", "explore"];

/** The sections an account starts with hidden. Accounts made before this existed hide none. */
export const NEW_USER_HIDDEN_NAV_SECTIONS: readonly NavSection[] = NAV_SECTIONS;

export function isNavSection(value: unknown): value is NavSection {
  return typeof value === "string" && (NAV_SECTIONS as readonly string[]).includes(value);
}

/** `hidden` with `section` shown or hidden, deduplicated and in menu order. */
export function withNavSectionVisible(hidden: readonly NavSection[], section: NavSection,
                                      visible: boolean): NavSection[] {
  return NAV_SECTIONS.filter(s => s === section ? !visible : hidden.includes(s));
}
