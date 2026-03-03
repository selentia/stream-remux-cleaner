import { describe, expect, it } from 'vitest';
import {
  IPC_CHANNELS as MAIN_IPC_CHANNELS,
  IPC_COMMAND_CHANNELS as MAIN_COMMAND_CHANNELS,
  IPC_EVENT_CHANNELS as MAIN_EVENT_CHANNELS,
} from '../../src/types/ipc.channels';
import {
  IPC_CHANNELS as RENDERER_IPC_CHANNELS,
  IPC_COMMAND_CHANNELS as RENDERER_COMMAND_CHANNELS,
  IPC_EVENT_CHANNELS as RENDERER_EVENT_CHANNELS,
} from '../../src/renderer/state/ipc.channels';

describe('ipc channel definitions', () => {
  it('keeps main and renderer channel maps synchronized', () => {
    expect(RENDERER_IPC_CHANNELS).toEqual(MAIN_IPC_CHANNELS);
    expect(RENDERER_COMMAND_CHANNELS).toEqual(MAIN_COMMAND_CHANNELS);
    expect(RENDERER_EVENT_CHANNELS).toEqual(MAIN_EVENT_CHANNELS);
  });

  it('keeps command and event channels unique', () => {
    const commandSet = new Set(MAIN_COMMAND_CHANNELS);
    const eventSet = new Set(MAIN_EVENT_CHANNELS);

    expect(commandSet.size).toBe(MAIN_COMMAND_CHANNELS.length);
    expect(eventSet.size).toBe(MAIN_EVENT_CHANNELS.length);
  });
});
