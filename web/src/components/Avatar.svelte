<script lang="ts">
  let { name, color, url = null, size = 44 }: { name: string; color: string; url?: string | null; size?: number } = $props();
</script>

<span class="avatar" style:width="{size}px" style:height="{size}px" style:background={color} style:font-size="{size * 0.4}px">
  {#if url}<img src={url} alt="" />{:else}{name.slice(0, 1) || '？'}{/if}
</span>

<style>
  .avatar {
    flex: none;
    border-radius: 50%;
    overflow: hidden;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    font-family: var(--serif);
    color: #f6efe2;
  }
  img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    object-position: top;
  }
</style>
