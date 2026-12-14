'use server';

import { render } from '@react-email/render';
import DemoRequestReceivedEmail from '../../emails/templates/COM/DemoRequestReceived';
import { CanonicalEmailPayload } from '../../emails/types/CanonicalEmail';
import { sendMail } from '@/lib/email/mailer';
import React from 'react'; // ensure React is in scope for JSX
import { SERVICES, serviceBaseUrl } from '@/lib/admin/services';

export interface DemoRequestFormInput {
  full_name: string;
  work_email: string;
  organization: string;
  job_title: string;
  country: string;
  operator_type: string;
  project_requirements?: string;
  source_page?: string;
}

export async function submitDemoRequest(data: DemoRequestFormInput) {
  try {
    // 1. Call Backend API
    // API_BASE_URL is kept as an override for existing setups; otherwise use the
    // request-forms service from the shared registry (no localhost fallback).
    const backendUrl = process.env.API_BASE_URL || serviceBaseUrl(SERVICES.requestForms);
    const response = await fetch(`${backendUrl}/v1/demo-requests`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        ...data,
        source_page: data.source_page || '/request-a-demo',
      }),
    });

    const result = await response.json();

    if (!response.ok) {
      console.error('Backend validation error:', result);
      return { success: false, error: result.message || 'Failed to submit demo request.' };
    }

    // 2. Prepare Canonical Email Payload
    // In a real app, this config might come from a DB for the specific tenant
    // For demo purposes, we construct it here based on the backend response.
    const payload: CanonicalEmailPayload = {
      identity: {
        tenant_id: 'default',
        operator_id: 'default',
        brand_id: 'zoikonex',
        environment_name: 'production',
        recipient_role: 'Prospect',
        recipient_locale: 'en-US',
        recipient_time_zone: 'UTC',
      },
      traceability: {
        event_type: 'COM.DEMO_REQUEST_RECEIVED.V1',
        event_version: '1.0',
        event_id: result.demo_request_id || `evt_${Date.now()}`,
        correlation_id: `req_${Date.now()}`,
        message_reference: `MSG-COM-001-${Date.now()}`,
        template_id: 'ZNX-EM-COM-001',
        template_version: '1.0',
      },
      rendering: {
        brand: {
          display_name: 'ZoikoNex',
          logo_url: '/image/ZoikoNex_Logo_Official/PNG/ZoikoNex_Logo_PNG.png',
          primary_color: '#0052FF',
        },
        sender: {
          from_name: 'ZoikoNex Sales',
          reply_to: 'sales@zoikonex.com',
        },
        support: {
          url: 'https://zoikonex.com/support',
        },
      },
      governance: {
        message_classification: 'Commercial transactional',
        message_legal_basis: 'Consent',
        message_preference_category: 'Transactional',
        message_sensitivity: 'Normal',
      },
      localizedValues: {
        currency_code: 'USD',
        date_local: new Date().toLocaleString(),
        date_utc: new Date().toISOString(),
        jurisdiction_code: 'GLOBAL',
        language_code: 'en',
      },
      eventData: {
        recipient_first_name: data.full_name.split(' ')[0], // rudimentary first name extraction
        prospect_organization_name: data.organization,
        prospect_contact_name: data.full_name,
      },
    };

    // 3. Render HTML
    const htmlOutput = await render(React.createElement(DemoRequestReceivedEmail, { payload }));

    // 4. Dispatch Email via multi-transport mailer
    const mailResult = await sendMail({
      to: data.work_email,
      subject: "We received your ZoikoNex demo request",
      html: htmlOutput,
      text: `Hello ${data.full_name}, thank you for requesting a demo with ZoikoNex. We have received your inquiry for ${data.organization}.`,
      metadata: {
        organization: data.organization,
        job_title: data.job_title,
        country: data.country,
        type: "DEMO_REQUEST",
      },
    });

    // The request itself is saved by the backend above; the confirmation
    // email is a courtesy. Say which happened instead of claiming both.
    if (!mailResult.success) {
      console.error("Demo request saved, confirmation email not sent:", mailResult.error);
      return {
        success: true,
        message: "Demo request submitted. We could not send the confirmation email, but our team has your request.",
      };
    }
    return {
      success: true,
      message: "Demo request submitted and confirmation email sent.",
      messageId: mailResult.messageId,
    };
  } catch (error: any) {
    console.error('Server Action Error:', error);
    return { success: false, error: error.message || 'An unexpected error occurred.' };
  }
}
