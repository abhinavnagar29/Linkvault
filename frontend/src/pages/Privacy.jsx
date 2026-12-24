import { useConfig } from '../hooks/useConfig';

const Section = ({ title, children }) => (
    <section className="mb-6">
        <h2 className="text-lg font-semibold text-white mb-2">{title}</h2>
        <div className="text-gray-300 leading-relaxed space-y-2">{children}</div>
    </section>
);

export default function Privacy() {
    const config = useConfig();
    return (
        <div className="max-w-2xl mx-auto p-4 py-10">
            <h1 className="text-3xl font-bold text-white mb-8">Privacy</h1>
            <Section title="What you share">
                <p>Text and files are stored until the link expires, is deleted, or is used up if it is a one-time link. They then stop opening at once. Text is erased at the same time or within minutes, and files are normally erased shortly after, when the next cleanup runs.</p>
                <p>Connections are encrypted. The content is not end-to-end encrypted, so whoever runs this site could technically read it. Do not share anything you would not trust to a hosted service.</p>
            </Section>
            <Section title="Your account">
                <p>We store your email, a one-way hash of your password, and the browser name and last-used time of each login, so you can see and end them in your profile.</p>
                {config?.google && <p>If you use Google, we receive your email address and an account identifier. We cannot see your password or anything else in your Google account.</p>}
                {config?.recipients && <p>If you share a link with specific people, their emails are stored until the link ends.</p>}
            </Section>
            <Section title="Cookies">
                <p>One cookie keeps you logged in. A second is set only by links that count each person once, so that coming back does not count you twice. There are no ads and no tracking.</p>
            </Section>
            <Section title="Other services">
                <p>The site runs on Vercel and Render, files are stored by Cloudinary, and fonts load from Google Fonts. Your internet address is used briefly to stop abuse.</p>
                {config?.documentSearch && <p>Only documents you choose to make searchable, and the questions you ask about them, are sent to Google Gemini.</p>}
            </Section>
        </div>
    );
}
