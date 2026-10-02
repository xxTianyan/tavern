import { mount } from 'svelte';
import './theme.css';
import { trackViewport } from './lib/viewport.ts';
import App from './App.svelte';

trackViewport();
mount(App, { target: document.getElementById('app')! });
