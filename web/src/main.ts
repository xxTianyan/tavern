import { mount } from 'svelte';
import './theme.css';
import { trackViewport } from './lib/viewport.ts';
import { applyTheme } from './lib/theme.ts';
import { watchForUpdates } from './lib/update.ts';
import App from './App.svelte';

applyTheme();
trackViewport();
watchForUpdates();
mount(App, { target: document.getElementById('app')! });
