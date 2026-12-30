<script lang="ts">
  import { coverUrl } from "./pixels.ts";

  let { src, name }: { src: string | null | undefined; name: string } = $props();
</script>

<img class="cover" src={coverUrl(src, name)} alt="" loading="lazy" draggable="false" />
