<script lang="ts">
  import Cover from "./Cover.svelte";
  import type { Group } from "./library.svelte.ts";

  let { groups, kind }: { groups: Group[]; kind: "artiste" | "playlist" } = $props();
</script>

<ul>
  {#each groups as group (group.key)}
    <li>
      <a href="#/{kind}/{encodeURIComponent(group.key)}">
        <Cover src={group.cover} name={group.name} />
        <b class="clip name">{group.name}</b>
        <small class="clip muted">{group.subtitle}</small>
      </a>
    </li>
  {/each}
</ul>

<style>
  ul { display: grid; grid-template-columns: repeat(auto-fill, minmax(156px, 1fr)); gap: 24px 20px; }
  li { min-width: 0; }
  b, small { display: block; }
  b { padding-top: 8px; }
</style>
