"use client";

import Link from "next/link";
import {
  BadgeCheck,
  Box,
  Cloud,
  CloudUpload,
  Globe,
  Layers,
  Share2,
  Shield,
  ShieldCheck,
  Users,
} from "lucide-react";

const heroHighlights = [
  {
    icon: "/image/Home1/launch-signal.svg",
    alt: "Launch & scale faster",
    label: "Launch & scale faster",
  },
  {
    icon: "/image/Home1/monetize-layers.svg",
    alt: "Monetize every subscriber",
    label: "Monetize every subscriber",
  },
  {
    icon: "/image/Home1/governance-chart.svg",
    alt: "Operate with governance & control",
    label: "Operate with governance & control",
  },
];

const platformHighlights = [
  { label: "18 Platform Domains", icon: Box },
  { label: "MVNOs • MVNAs • MNOs • MVNEs", icon: Users },
  { label: "Global by Design", icon: Globe },
  { label: "Cloud • Private • Hybrid", icon: Cloud },
];

const trustPillars = [
  { line1: "Security &", line2: "Data Protection", icon: ShieldCheck },
  { line1: "Multi-Tenant", line2: "Isolation", icon: Layers },
  { line1: "Regulatory", line2: "Compliance", icon: Shield },
  { line1: "Audit-Ready", line2: "& Traceable", icon: BadgeCheck },
  { line1: "Resilient &", line2: "Highly Available", icon: CloudUpload },
  { line1: "Open &", line2: "Interoperable", icon: Share2 },
];

export default function HomePage() {
  return (
    <div className="w-full overflow-x-hidden font-['Inter',sans-serif]">
      {/* Hero Banner */}
      <section className="relative w-full overflow-hidden bg-gradient-to-br from-[#06244F] via-[#0A3E82] to-[#1262B5]">
        {/* Desktop Full-Bleed Hero Artwork (globe + Operator Console laptop + Integrated Platform bar) */}
        <img
          src="/image/Home1/zoiko%20nex%20hero%20section.png"
          alt="ZoikoNex Operator Console and Integrated Platform across 18 telecom domains"
          className="hidden lg:block w-full h-[600px] xl:h-[680px] 2xl:h-[736px] object-cover object-right select-none"
        />

        {/* Desktop left-to-right readability gradient overlay */}
        <div
          aria-hidden="true"
          className="hidden lg:block absolute inset-0 bg-gradient-to-r from-[#031838]/65 via-[#031838]/30 via-[34%] to-transparent to-[52%] pointer-events-none"
        />

        {/* Hero Text Content */}
        <div className="relative lg:absolute lg:inset-0 z-10 flex items-center">
          <div className="w-full mx-auto max-w-[1320px] px-5 sm:px-7 pt-12 pb-6 lg:py-0">
            <div className="max-w-[600px] lg:max-w-[500px] xl:max-w-[580px] 2xl:max-w-[640px] flex flex-col items-start gap-4">
              {/* Eyebrow */}
              <div className="flex flex-wrap items-center gap-3.5 pt-px pb-0.5">
                <span className="text-[#C2DDF8] text-[11px] sm:text-xs font-extrabold uppercase tracking-wider">
                  ZOIKONEX &nbsp;|&nbsp; GOVERNED TELECOM MONETIZATION
                </span>
                <span className="h-[3px] w-14 rounded-full bg-[#78C828] shrink-0" />
              </div>

              {/* Headline */}
              <h1 className="text-4xl sm:text-5xl lg:text-[46px] xl:text-[56px] 2xl:text-[60px] font-extrabold leading-[1.03] tracking-[-0.02em] text-white [text-shadow:0px_2px_20px_rgba(3,24,56,0.35)]">
                The Infrastructure
                <br />
                Behind Modern{" "}
                <span className="text-lime-300">
                  Telecom
                  <br />
                  Operations.
                </span>
              </h1>

              {/* Subtitle */}
              <p className="max-w-[490px] pt-1 text-sm sm:text-base font-normal leading-7 text-[#E2ECF7]">
                One governed OSS/BSS platform connecting subscriber operations,
                provisioning, charging, billing, payments, and financial control
                across operators and markets.
              </p>

              {/* 3 Feature Highlights */}
              <div className="flex flex-wrap items-center gap-x-5 xl:gap-x-6 gap-y-3 pt-2">
                {heroHighlights.map((item) => (
                  <div
                    key={item.label}
                    className="flex items-center gap-2.5 max-w-[192px]"
                  >
                    <img
                      src={item.icon}
                      alt={item.alt}
                      width={24}
                      height={24}
                      className="h-6 w-6 shrink-0 object-contain"
                    />
                    <span className="text-xs font-bold leading-4 text-[#EAF3FE]">
                      {item.label}
                    </span>
                  </div>
                ))}
              </div>

              {/* CTA Buttons */}
              <div className="flex flex-wrap items-center gap-3.5 pt-3.5">
                <Link
                  href="/request-a-demo"
                  className="inline-flex items-center justify-center gap-2 rounded-xl bg-white px-6 py-3.5 text-sm sm:text-base font-bold text-[#0F437C] shadow-[0px_14px_30px_-12px_rgba(0,0,0,0.40)] transition hover:bg-[#F3F8FE] active:scale-[0.99]"
                >
                  <span>Request a Demo</span>
                  <img
                    src="/image/Home1/arrow-right.svg"
                    alt=""
                    aria-hidden="true"
                    width={16}
                    height={16}
                    className="h-4 w-4 shrink-0"
                  />
                </Link>

                <Link
                  href="/platform"
                  className="inline-flex items-center justify-center gap-2.5 rounded-xl bg-white/10 px-6 py-3.5 text-sm sm:text-base font-bold text-white ring-1 ring-inset ring-white/55 backdrop-blur-sm transition hover:bg-white/20 active:scale-[0.99]"
                >
                  <span className="flex h-6 w-6 items-center justify-center rounded-full bg-white shrink-0">
                    <img
                      src="/image/Home1/play-icon.svg"
                      alt=""
                      aria-hidden="true"
                      width={12}
                      height={12}
                      className="h-3 w-3 shrink-0"
                    />
                  </span>
                  <span>Explore the Platform</span>
                </Link>
              </div>
            </div>
          </div>
        </div>

        {/* Mobile / Tablet Hero Artwork (stacked below text so it stays unobstructed) */}
        <div className="relative lg:hidden w-full">
          <img
            src="/image/Home1/zoiko%20nex%20hero%20section.png"
            alt="ZoikoNex Operator Console and Integrated Platform across 18 telecom domains"
            className="w-full h-auto object-cover object-right"
          />
        </div>
      </section>

      {/* Key Platform Highlights Strip */}
      <section className="w-full bg-white py-5 sm:py-6">
        <div className="mx-auto max-w-[1220px] px-5 sm:px-7">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:flex lg:items-center lg:justify-between gap-4 sm:gap-5">
            {platformHighlights.map((item, idx) => {
              const Icon = item.icon;
              const isLast = idx === platformHighlights.length - 1;
              return (
                <div
                  key={item.label}
                  className={`flex items-center justify-center lg:justify-start gap-3 ${
                    !isLast ? "lg:pr-8 lg:border-r lg:border-[#E3E8EF]" : ""
                  }`}
                >
                  <Icon
                    className="h-6 w-6 sm:h-7 sm:w-7 text-[#4E8A18] shrink-0"
                    strokeWidth={1.9}
                  />
                  <span className="text-sm sm:text-base font-extrabold text-[#16345C]">
                    {item.label}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* Built for Global Telecom Trust Bar */}
      <section className="w-full bg-gradient-to-r from-[#071D3D] via-[#0E365B] to-[#0B4F5C]">
        <div className="mx-auto max-w-[1320px] px-5 sm:px-7 py-6 sm:py-7">
          <div className="flex flex-col lg:flex-row lg:items-center gap-6 lg:gap-7">
            <div className="shrink-0 lg:pr-6 lg:border-r-[3px] lg:border-[#78C828] text-center lg:text-left">
              <h2 className="text-xl sm:text-2xl font-extrabold text-white tracking-tight">
                Built for Global Telecom
              </h2>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 lg:flex lg:flex-1 lg:items-center lg:justify-between gap-5 lg:gap-6">
              {trustPillars.map((pillar) => {
                const Icon = pillar.icon;
                return (
                  <div
                    key={pillar.line1}
                    className="flex items-center gap-2.5 justify-center sm:justify-start"
                  >
                    <Icon
                      className="h-5 w-5 sm:h-6 sm:w-6 text-[#D6E7FB] shrink-0"
                      strokeWidth={1.8}
                    />
                    <span className="text-xs font-semibold leading-4 text-[#D6E7FB]">
                      {pillar.line1}
                      <br />
                      {pillar.line2}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
