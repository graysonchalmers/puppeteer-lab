/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */
import React from 'react';
import { ArrowRight, Fingerprint, Gamepad2, PenTool, Smile, Video } from 'lucide-react';
import { AppMode } from '../types';
import { useIsPhone } from '../hooks/useIsPhone';
import Brand from './Brand';

interface DemoHubProps {
  onSelectMode: (mode: AppMode) => void;
}

const DEMOS: { id: AppMode; title: string; text: string; points: string[]; icon: React.ReactNode }[] = [
  {
    id: 'face', title: 'Face Puppet', icon: <Smile size={20} strokeWidth={1.5} />,
    text: 'A 3D puppet that copies your head, face and voice.',
    points: ['Smiles, winks, brows and speech', 'Eyes follow your gaze', 'Record a take and replay it with sound'],
  },
  {
    id: 'telemetry', title: 'Hand Telemetry', icon: <Fingerprint size={20} strokeWidth={1.5} />,
    text: 'See exactly what the camera reads from your hands.',
    points: ['21 joints per hand', 'Distances, speed and gestures', 'Pinch to grab a 3D cube'],
  },
  {
    id: 'aircanvas', title: 'Air Canvas', icon: <PenTool size={20} strokeWidth={1.5} />,
    text: 'Draw 3D lines in the air by pinching.',
    points: ['Right hand draws', 'Left hand moves, or holds to erase', 'Air buttons undo and clear'],
  },
  {
    id: 'game', title: 'Tempo Strike', icon: <Gamepad2 size={20} strokeWidth={1.5} />,
    text: 'Your hands become two sabers. Slice the beat.',
    points: ['A red and a blue saber', 'Targets land on the music', 'Faster swings score more'],
  },
  {
    id: 'recorder', title: 'Motion Recorder', icon: <Video size={20} strokeWidth={1.5} />,
    text: 'Record hand motion and your voice, then replay both in 3D.',
    points: ['Sound and motion stay in step', 'Orbit and scrub the take', 'Export for Blender or Maya'],
  },
];

const DemoHub: React.FC<DemoHubProps> = ({ onSelectMode }) => {
  const isPhone = useIsPhone();
  return (
    <div data-testid="demo-hub" className="w-full h-full overflow-y-auto bg-canvas text-ink select-none" style={{ touchAction: 'pan-y' }}>
      <div className="max-w-6xl mx-auto px-4 pt-4 pb-16">
        <header className="flex items-center"><Brand /></header>
        <h2 className="mt-8 text-sm font-semibold">Pick a demo</h2>
        <p className="mt-1 mb-4 text-[13px] font-normal text-muted">All you need is a webcam. The picture never leaves this device.</p>
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {DEMOS.map((d) => (
            <button
              key={d.id}
              type="button"
              onClick={() => onSelectMode(d.id)}
              title={`Open ${d.title}`}
              className="group flex flex-col text-left p-4 rounded-xl bg-raised border border-line transition-colors hover:bg-hover active:bg-strong"
            >
              <span className="w-full flex items-center gap-2 text-muted">
                {d.icon}
                <span className="text-sm font-semibold text-ink">{d.title}</span>
                <ArrowRight size={16} strokeWidth={1.5} className="ml-auto text-subtle group-hover:text-ink" />
              </span>
              <span className="block mt-2 text-[13px] font-normal text-muted">{d.text}</span>
              <span className="block mt-3 space-y-0.5">
                {d.points.map((p) => <span key={p} className="block text-xs font-normal text-subtle">{p}</span>)}
              </span>
              {isPhone && d.id !== 'face' && <span className="block mt-3 text-xs text-warn">Best on a desktop</span>}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
};

export default DemoHub;
