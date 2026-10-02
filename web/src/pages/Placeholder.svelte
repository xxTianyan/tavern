<script lang="ts">
  import TabBar from '../components/TabBar.svelte';
</script>

<main>
  <div class="scroll">
    <h1>设置</h1>
    <p>访问密码、配色和备份会在之后的版本加入。</p>
  </div>
  <TabBar active="settings" />
</main>

<style>
  main {
    height: 100%;
    display: flex;
    flex-direction: column;
  }
  .scroll {
    flex: 1;
    padding: calc(12px + env(safe-area-inset-top, 0px)) 20px 0;
    max-width: 600px;
    width: 100%;
    margin: 0 auto;
  }
  h1 {
    margin: 10px 0 16px;
    font-family: var(--serif);
    font-size: 30px;
    font-weight: 600;
    letter-spacing: 0.06em;
  }
  p {
    color: var(--mute);
    font-size: 14px;
    line-height: 1.8;
  }
</style>
