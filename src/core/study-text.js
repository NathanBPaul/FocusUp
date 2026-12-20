// The extension and the API use the same canonical input. Never forward a page URL or ID.
function clean(value, limit) {
  return value.slice(0, 6000).normalize("NFKC")
    .replace(/(?:https?:\/\/|www\.)\S+|\S+@\S+\.\S+|(?:^|\s)@[\p{L}\p{N}_.-]+/giu, " ")
    .replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\ufeff\s]+/gu, " ")
    .trim().slice(0, limit).trimEnd();
}

export function studyText({ title, description = "" } = {}) {
  if (typeof title !== "string" || typeof description !== "string") return null;
  const name = clean(title, 200);
  return name ? { title: name, description: clean(description, 800) } : null;
}
