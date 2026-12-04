// The spectrum of a plugin's own output, for the panel to draw behind an EQ's or a filter's curve
// (decision 163). The site's bench reads it from a Web Audio analyser (src/lib/audio/spectrum.ts);
// a plugin in a DAW works out the same here, so the page draws one thing for both
// (platform/web/mapping.js, spectrumDriver).
//
// Two parts, and no JUCE in either, so both are tested with a bare compiler (tools/test-platform.cpp):
//
// - HostSpectrum is the tap. The audio thread hands it each block as it leaves (after the bypass's
//   fade: what the host hears), and only while a page has asked for a spectrum does it copy the
//   block, as one channel, into a ring that the editor empties on its timer. One writer, one
//   reader, two atomic counters: no lock, no memory made, no wait. With no window open, or a panel
//   with no curve, the audio thread reads one flag and does nothing more.
//
// - SpectrumAnalysis is the arithmetic, on the editor's thread: the last 8192 samples under a
//   Blackman window, a transform, each bin's size over the transform's length, in decibels, as a
//   Web Audio analyser with no smoothing answers them (a full-scale sine reads about -13.6); then
//   96 bands along the display's frequency axis, 20 Hz to 20 kHz on a log scale, each the mean
//   power of the bins inside it, to a tenth of a decibel.
#pragma once

#include <algorithm>
#include <atomic>
#include <cmath>
#include <cstdint>
#include <vector>

namespace pangea
{

class HostSpectrum
{
public:
    static_assert (std::atomic<std::uint32_t>::is_always_lock_free, "the ring's counters must never lock");

    /** The ring holds this many samples: over a third of a second at 96 kHz, many looks of the timer. */
    static constexpr std::uint32_t capacity = 32768;

    HostSpectrum() : ring (capacity, 0.0f) {}
    HostSpectrum (const HostSpectrum&) = delete;
    HostSpectrum& operator= (const HostSpectrum&) = delete;

    /** The rate the sound runs at, told when the plugin is prepared, for the editor's arithmetic. */
    void prepare (double sampleRate) noexcept { rate.store (sampleRate, std::memory_order_relaxed); }
    double sampleRate() const noexcept { return rate.load (std::memory_order_relaxed); }

    /** The audio thread: the block as it leaves. The two sides are mixed to one, as an analyser does;
        a mono block is itself. What does not fit, because nobody has read for a while, is dropped. */
    void capture (const float* const* channels, int numChannels, int numSamples) noexcept
    {
        if (wanted.load (std::memory_order_relaxed) <= 0 || channels == nullptr || numChannels <= 0 || numSamples <= 0)
            return;
        const float* left = channels[0];
        const float* right = channels[std::min (1, numChannels - 1)];
        if (left == nullptr || right == nullptr)
            return;
        const std::uint32_t w = writeAt.load (std::memory_order_relaxed);
        const std::uint32_t room = capacity - (w - readAt.load (std::memory_order_acquire));
        const std::uint32_t n = std::min ((std::uint32_t) numSamples, room);
        for (std::uint32_t i = 0; i < n; ++i)
            ring[(w + i) & (capacity - 1)] = 0.5f * (left[i] + right[i]);
        writeAt.store (w + n, std::memory_order_release);
    }

    /** The editor's thread: a page wants the spectrum from now, or no longer does. What the ring held
        from before is left behind, so the first look is of the sound now. */
    void want (bool yes) noexcept
    {
        if (yes)
        {
            readAt.store (writeAt.load (std::memory_order_acquire), std::memory_order_release);
            wanted.fetch_add (1, std::memory_order_relaxed);
        }
        else
            wanted.fetch_sub (1, std::memory_order_relaxed);
    }

    /** The editor's thread: takes what has arrived since the last look into `latest`, which keeps
        the newest samples it has room for, oldest first. Answers how many arrived. */
    int take (std::vector<float>& latest) noexcept
    {
        const std::uint32_t r = readAt.load (std::memory_order_relaxed);
        const std::uint32_t n = writeAt.load (std::memory_order_acquire) - r;
        const std::uint32_t size = (std::uint32_t) latest.size();
        if (n > 0 && size > 0)
        {
            const std::uint32_t kept = std::min (n, size);
            if (kept < size)
                std::copy (latest.begin() + kept, latest.end(), latest.begin());
            for (std::uint32_t i = 0; i < kept; ++i)
                latest[size - kept + i] = ring[(r + n - kept + i) & (capacity - 1)];
        }
        readAt.store (r + n, std::memory_order_release);
        return (int) n;
    }

private:
    std::vector<float> ring;
    std::atomic<std::uint32_t> writeAt { 0 }, readAt { 0 };
    std::atomic<int> wanted { 0 };
    std::atomic<double> rate { 0.0 };
};

class SpectrumAnalysis
{
public:
    static constexpr int order = 13;
    static constexpr int size = 1 << order;   // 8192, the bench's SPECTRUM_FFT
    static constexpr int numBins = size / 2;
    static constexpr int numBands = 96;       // the page's SPECTRUM_BANDS
    static constexpr float silenceDb = -140.0f;
    static constexpr double minHz = 20.0, maxHz = 20000.0;

    SpectrumAnalysis() : window ((size_t) size), cosines ((size_t) size / 2), sines ((size_t) size / 2),
                         re ((size_t) size), im ((size_t) size), bins ((size_t) numBins)
    {
        const double pi = 3.14159265358979323846;
        for (int i = 0; i < size; ++i)
        {
            const double x = 2.0 * pi * i / size;
            window[(size_t) i] = (float) (0.42 - 0.5 * std::cos (x) + 0.08 * std::cos (2.0 * x));
        }
        for (int i = 0; i < size / 2; ++i)
        {
            cosines[(size_t) i] = (float) std::cos (2.0 * pi * i / size);
            sines[(size_t) i] = (float) -std::sin (2.0 * pi * i / size);
        }
    }

    /** The bands of `latest` (`size` samples, oldest first) at this sample rate, into `out`
        (`numBands` values, in decibels to a tenth, never below silenceDb). */
    void bandsOf (const std::vector<float>& latest, double sampleRate, float* out)
    {
        if ((int) latest.size() != size)
        {
            std::fill (out, out + numBands, silenceDb);
            return;
        }
        for (int i = 0; i < size; ++i)
        {
            re[(size_t) reversed (i)] = latest[(size_t) i] * window[(size_t) i];
            im[(size_t) i] = 0.0f;
        }
        for (int half = 1; half < size; half <<= 1)
        {
            const int stride = size / (2 * half);
            for (int start = 0; start < size; start += 2 * half)
                for (int k = 0; k < half; ++k)
                {
                    const float c = cosines[(size_t) (k * stride)], s = sines[(size_t) (k * stride)];
                    const size_t a = (size_t) (start + k), b = a + (size_t) half;
                    const float tr = re[b] * c - im[b] * s, ti = re[b] * s + im[b] * c;
                    re[b] = re[a] - tr;
                    im[b] = im[a] - ti;
                    re[a] += tr;
                    im[a] += ti;
                }
        }
        for (int i = 0; i < numBins; ++i)
        {
            const float size2 = re[(size_t) i] * re[(size_t) i] + im[(size_t) i] * im[(size_t) i];
            const float db = 10.0f * std::log10 (size2 / ((float) size * (float) size));
            bins[(size_t) i] = std::isfinite (db) ? db : silenceDb;
        }
        bandsFromBins (bins.data(), numBins, sampleRate, out, numBands);
    }

    /** The bands of an analyser's bins, in decibels: bin `i` at `i * sampleRate / (2 * n)` hertz.
        The same arithmetic as the site's spectrumBands (src/lib/audio/spectrum.ts), and tested
        against the same numbers. */
    static void bandsFromBins (const float* binsDb, int n, double sampleRate, float* out, int count)
    {
        if (n < 2 || ! (sampleRate > 0.0) || count < 2)
        {
            std::fill (out, out + std::max (0, count), silenceDb);
            return;
        }
        const double binHz = sampleRate / 2.0 / n;
        const double ratio = maxHz / minHz;
        const auto level = [binsDb] (int i) { return std::isfinite (binsDb[i]) ? (double) binsDb[i] : (double) silenceDb; };
        for (int k = 0; k < count; ++k)
        {
            const double from = minHz * std::pow (ratio, (k - 0.5) / (count - 1)) / binHz;
            const double to = minHz * std::pow (ratio, (k + 0.5) / (count - 1)) / binHz;
            const int first = (int) std::ceil (from);
            const int last = std::min (n - 1, (int) std::floor (to));
            double db;
            if (from >= n - 1)
                db = silenceDb;
            else if (last < first)
            {
                const double at = std::min ((double) (n - 1), (from + to) / 2.0);
                const int below = (int) std::floor (at);
                const double a = level (below), b = level (std::min (n - 1, below + 1));
                db = a + (b - a) * (at - below);
            }
            else
            {
                double power = 0.0;
                for (int i = first; i <= last; ++i)
                    power += std::pow (10.0, level (i) / 10.0);
                db = 10.0 * std::log10 (power / (last - first + 1));
            }
            out[k] = (float) (std::round (std::max ((double) silenceDb, db) * 10.0) / 10.0);
        }
    }

private:
    std::vector<float> window, cosines, sines, re, im, bins;

    static int reversed (int i) noexcept
    {
        int r = 0;
        for (int bit = 0; bit < order; ++bit)
            r |= ((i >> bit) & 1) << (order - 1 - bit);
        return r;
    }
};

} // namespace pangea
