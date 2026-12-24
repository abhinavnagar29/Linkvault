export default function Logo({ className = 'w-10 h-10' }) {
    return (
        <span className={`${className} shrink-0 rounded-lg bg-gradient-to-br from-primary-600 to-accent-600 flex items-center justify-center p-1`}>
            <img src="/favicon.svg" alt="" className="w-full h-full" />
        </span>
    );
}
