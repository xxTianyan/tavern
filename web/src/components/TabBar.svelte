<script lang="ts">
  let { active }: { active: 'library' | 'characters' | 'styles' | 'settings' } = $props();
  const tabs = [
    { key: 'library', label: '故事', href: '#/' },
    { key: 'characters', label: '角色', href: '#/characters' },
    { key: 'styles', label: '文风', href: '#/styles' },
    { key: 'settings', label: '设置', href: '#/settings' },
  ] as const;
</script>

<nav class="tabbar">
  {#each tabs as t}
    <a href={t.href} class:on={t.key === active} aria-current={t.key === active ? 'page' : undefined}>{t.label}</a>
  {/each}
</nav>

<style>
  .tabbar {
    display: flex;
    justify-content: space-around;
    padding: 10px 0 calc(10px + env(safe-area-inset-bottom, 0px));
    border-top: 1px solid var(--line);
    background: var(--bg);
  }
  a {
    flex: 1;
    text-align: center;
    font-size: 13px;
    color: var(--mute);
    text-decoration: none;
    padding: 4px 0;
  }
  a.on {
    color: var(--accent);
  }
</style>
