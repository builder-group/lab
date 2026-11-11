import React from 'react';
import { Button, Field, inputClass } from '@/components/ui';
import { EMPTY_ORGANISATION, getOrganisation, MAX_LOGO_BYTES, saveOrganisation, type Organisation } from './store';

const FIELDS: { key: Exclude<keyof Organisation, 'logo'>; label: string; placeholder?: string }[] = [
	{ key: 'name', label: 'Organisation name', placeholder: 'Your organisation' },
	{ key: 'contactName', label: 'Your name', placeholder: 'John Smith' },
	{ key: 'email', label: 'Email' },
	{ key: 'phone', label: 'Phone number', placeholder: '+44 1234 567890' },
	{ key: 'website', label: 'Website' },
	{ key: 'registrationNumber', label: 'Registration or VAT number', placeholder: 'VAT123456789' },
	{ key: 'address', label: 'Business address', placeholder: '123 Main St, City, Postcode' }
];

function readAsDataUrl(file: File): Promise<string> {
	return new Promise((resolve, reject) => {
		const reader = new FileReader();
		reader.onload = () => resolve(String(reader.result));
		reader.onerror = () => reject(reader.error ?? new Error('Could not read the file'));
		reader.readAsDataURL(file);
	});
}

/** The business details printed on the title block of exported diagrams. Kept in this browser. */
export function OrganisationSection() {
	const [draft, setDraft] = React.useState<Organisation>(EMPTY_ORGANISATION);
	const [status, setStatus] = React.useState<{ kind: 'saved' | 'error'; message: string } | null>(null);
	const fileRef = React.useRef<HTMLInputElement>(null);

	React.useEffect(() => {
		getOrganisation()
			.then((stored) => {
				if (stored) setDraft(stored);
			})
			.catch(() => undefined);
	}, []);

	const pickLogo = async (file: File) => {
		if (!/^image\/(png|jpeg)$/.test(file.type)) {
			setStatus({ kind: 'error', message: 'The logo needs to be a PNG or JPG.' });
			return;
		}
		if (file.size > MAX_LOGO_BYTES) {
			setStatus({ kind: 'error', message: 'The logo needs to be 1 MB or smaller.' });
			return;
		}
		const logo = await readAsDataUrl(file);
		setDraft((current) => ({ ...current, logo }));
		setStatus(null);
	};

	const removeLogo = () => {
		setDraft((current) => {
			const { logo: _logo, ...rest } = current;
			return rest;
		});
	};

	const save = async (event: React.FormEvent) => {
		event.preventDefault();
		try {
			await saveOrganisation(draft);
			setStatus({ kind: 'saved', message: 'Organisation details saved.' });
		} catch (cause) {
			setStatus({ kind: 'error', message: `Couldn't save organisation details: ${(cause as Error).message}` });
		}
	};

	return (
		<section aria-labelledby="organisation-title">
			<h2 id="organisation-title" className="font-display text-lg font-semibold">
				Organisation
			</h2>
			<p className="text-muted-foreground mb-4 text-sm">Your business details. These print on the title block of the diagrams you export.</p>
			<form className="flex max-w-xl flex-col gap-3" onSubmit={(event) => void save(event)}>
				<div className="flex items-center gap-4">
					<div className="border-border bg-muted flex h-20 w-20 shrink-0 items-center justify-center overflow-hidden rounded-md border">
						{draft.logo ? (
							<img src={draft.logo} alt="Organisation logo" className="h-full w-full object-contain" />
						) : (
							<span className="text-muted-foreground text-xs">No logo</span>
						)}
					</div>
					<div>
						<div className="flex gap-2">
							<Button onClick={() => fileRef.current?.click()}>Upload</Button>
							{draft.logo ? <Button onClick={removeLogo}>Remove logo</Button> : null}
						</div>
						<p className="text-muted-foreground mt-1 text-xs">Best as a square image. PNG or JPG, up to 1 MB.</p>
					</div>
					<input
						ref={fileRef}
						type="file"
						accept="image/png,image/jpeg"
						aria-label="Logo file"
						className="hidden"
						onChange={(event) => {
							const file = event.target.files?.[0];
							event.target.value = '';
							if (file) void pickLogo(file);
						}}
					/>
				</div>
				{FIELDS.map(({ key, label, placeholder }) => (
					<Field key={key} label={label}>
						<input
							className={inputClass}
							{...(placeholder ? { placeholder } : {})}
							value={draft[key]}
							onChange={(event) => setDraft((current) => ({ ...current, [key]: event.target.value }))}
						/>
					</Field>
				))}
				{status ? (
					<p role={status.kind === 'error' ? 'alert' : 'status'} className={status.kind === 'error' ? 'text-destructive text-sm' : 'text-sm'}>
						{status.message}
					</p>
				) : null}
				<div>
					<Button type="submit" variant="primary">
						Save organisation
					</Button>
				</div>
			</form>
		</section>
	);
}
