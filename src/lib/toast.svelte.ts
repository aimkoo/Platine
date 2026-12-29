export const toast = $state({ message: "" });

let timer: ReturnType<typeof setTimeout>;

export function notify(message: string) {
  toast.message = message;
  clearTimeout(timer);
  timer = setTimeout(() => (toast.message = ""), 5000);
}
