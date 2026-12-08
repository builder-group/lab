import { createLucideIcon } from 'lucide-react';
import React from 'react';
import { IconButton, PlayIcon, Slider } from '@/components';

/**
 * An audio file's player, drawn from the library's parts rather than WebKit's gray control strip, in the manner of
 * Notion's: play or pause, the time played, the position as a slider, and the length. The `<audio>` element plays and
 * seeks through `kioku-file:`'s byte ranges, without controls of its own.
 */
export const AudioPlayer: React.FC<TAudioPlayerProps> = (props) => {
	const { src, name } = props;
	const audioRef = React.useRef<HTMLAudioElement>(null);
	const [isPlaying, setIsPlaying] = React.useState(false);
	const [time, setTime] = React.useState(0);
	const [duration, setDuration] = React.useState(0);
	const toggle = (): void => {
		const audio = audioRef.current;
		if (audio == null) {
			return;
		}
		if (audio.paused) {
			void audio.play().catch(() => setIsPlaying(false));
		} else {
			audio.pause();
		}
	};
	const length = Number.isFinite(duration) ? duration : 0;
	return (
		<div className="kioku-audio-player">
			<audio
				ref={audioRef}
				src={src}
				preload="metadata"
				aria-label={name}
				onPlay={() => setIsPlaying(true)}
				onPause={() => setIsPlaying(false)}
				onEnded={() => setIsPlaying(false)}
				onTimeUpdate={(e) => setTime(e.currentTarget.currentTime)}
				onLoadedMetadata={(e) => setDuration(e.currentTarget.duration)}
				onDurationChange={(e) => setDuration(e.currentTarget.duration)}
			/>
			<IconButton
				label={isPlaying ? 'Pause' : 'Play'}
				aria-pressed={isPlaying}
				onClick={toggle}
				// Filled glyphs, as every player's play and pause are
				className="[&_svg]:fill-current"
			>
				{isPlaying ? <PauseIcon /> : <PlayIcon />}
			</IconButton>
			<span className="kioku-audio-time">{clock(time)}</span>
			<Slider
				aria-label="Position"
				min={0}
				max={Math.max(length, 0.01)}
				step={1}
				value={Math.min(time, length)}
				disabled={length === 0}
				onValueChange={(value) => {
					const audio = audioRef.current;
					if (audio != null && typeof value === 'number') {
						audio.currentTime = value;
						setTime(value);
					}
				}}
				className="min-w-0 flex-1"
			/>
			<span className="kioku-audio-time">{clock(length)}</span>
		</div>
	);
};

interface TAudioPlayerProps {
	/** The file's address as the window loads it */
	src: string;
	/** Its name, for screen readers */
	name: string;
}

/** Seconds as a player writes them, "0:07" or "1:02:05" */
function clock(seconds: number): string {
	const whole = Math.max(0, Math.floor(seconds));
	const s = String(whole % 60).padStart(2, '0');
	const m = Math.floor(whole / 60) % 60;
	const h = Math.floor(whole / 3600);
	return h > 0 ? `${String(h)}:${String(m).padStart(2, '0')}:${s}` : `${String(m)}:${s}`;
}

// Lucide's pause, which the library's icons don't have yet
const PauseIcon = createLucideIcon('pause', [
	['rect', { x: '14', y: '3', width: '5', height: '18', rx: '1', key: 'kioku-pause-right' }],
	['rect', { x: '5', y: '3', width: '5', height: '18', rx: '1', key: 'kioku-pause-left' }]
]);
