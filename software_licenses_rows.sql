--
-- PostgreSQL database dump
--

\restrict AHra7UvRcBo63tXgetOO4KBnQIi8P1ECPNCvaNYV9qfwr9ya1kU7iJl2mq37Rp9

-- Dumped from database version 18.3
-- Dumped by pg_dump version 18.3

SET statement_timeout = 0;
SET lock_timeout = 0;
SET idle_in_transaction_session_timeout = 0;
SET transaction_timeout = 0;
SET client_encoding = 'UTF8';
SET standard_conforming_strings = on;
SELECT pg_catalog.set_config('search_path', '', false);
SET check_function_bodies = false;
SET xmloption = content;
SET client_min_messages = warning;
SET row_security = off;

SET default_tablespace = '';

SET default_table_access_method = heap;

--
-- Name: software_licenses; Type: TABLE; Schema: public; Owner: chologic.tech
--

CREATE TABLE public.software_licenses (
    id bigint NOT NULL,
    item_id integer,
    supplier_id integer,
    property_id integer,
    software_name character varying(150) NOT NULL,
    license_key character varying(255),
    license_type character varying(50) DEFAULT 'Subscription'::character varying NOT NULL,
    billing_cycle character varying(30),
    seats_total integer DEFAULT 1 NOT NULL,
    seats_used integer DEFAULT 0 NOT NULL,
    start_date date,
    renewal_date date,
    status character varying(30) DEFAULT 'Active'::character varying NOT NULL,
    notes text,
    created_at timestamp(0) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    stock_in_log_id bigint
);


ALTER TABLE public.software_licenses OWNER TO "chologic.tech";

--
-- Name: software_licenses_id_seq; Type: SEQUENCE; Schema: public; Owner: chologic.tech
--

CREATE SEQUENCE public.software_licenses_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


ALTER SEQUENCE public.software_licenses_id_seq OWNER TO "chologic.tech";

--
-- Name: software_licenses_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: chologic.tech
--

ALTER SEQUENCE public.software_licenses_id_seq OWNED BY public.software_licenses.id;


--
-- Name: software_licenses id; Type: DEFAULT; Schema: public; Owner: chologic.tech
--

ALTER TABLE ONLY public.software_licenses ALTER COLUMN id SET DEFAULT nextval('public.software_licenses_id_seq'::regclass);


--
-- Data for Name: software_licenses; Type: TABLE DATA; Schema: public; Owner: chologic.tech
--

INSERT INTO public.software_licenses VALUES (1, 34, 15, 2, 'Windows 11 Pro', 'VK7JG-NPHTM-C97JM-9MPGT-3V66T', 'Volume', 'Annual', 10, 0, '2026-12-09', '2027-12-09', 'Active', 'Stock-in #11', '2026-12-10 11:56:24+08', 11);
INSERT INTO public.software_licenses VALUES (4, 36, 14, 2, 'Microsoft Office 365 Pro Plus', '6KTFN-PQH9H T8MMB-YG8K4-367TX', 'Subscription', 'Annual', 5, 0, '2026-12-10', '2027-12-10', 'Active', NULL, '2026-12-10 15:36:05+08', NULL);
INSERT INTO public.software_licenses VALUES (5, 36, 14, 2, 'Microsoft Office 365 Pro Plus', 'KBDNM-R8CD9-RK366-WFM3X-C7GXK', 'Subscription', 'Annual', 2, 0, '2026-12-10', NULL, 'Active', 'Stock-in #16', '2026-12-10 15:42:42+08', 16);
INSERT INTO public.software_licenses VALUES (6, 36, 14, 2, 'Microsoft Office 365 Pro Plus', 'MH2KN-96KYR-GTRD4-KBKP4-Q9JP9', 'Subscription', 'Annual', 2, 0, '2026-12-10', NULL, 'Active', 'Stock-in #17', '2026-12-10 15:48:12+08', 17);
INSERT INTO public.software_licenses VALUES (7, 36, 15, 2, 'Microsoft Office 365 Pro Plus', '2MNJP-QY9KX-MKBKM-9VFJ2-CJ9KK', 'Perpetual', 'One-Time', 1, 0, '2026-12-10', NULL, 'Active', 'Stock-in #18', '2026-12-10 15:53:04+08', 18);
INSERT INTO public.software_licenses VALUES (8, 36, 14, 2, 'Microsoft Office 365 Pro Plus', 'NK8R7-8VXCQ 3M2FM-8446R-WFD6X', 'Subscription', 'Annual', 2, 0, '2026-12-10', NULL, 'Active', 'Stock-in #19', '2026-12-10 15:57:42+08', 19);
INSERT INTO public.software_licenses VALUES (9, 36, 12, 2, 'Microsoft Office 365 Pro Plus', 'N4M7D-PD46X-TJ2HQ-RPDD7-T28P9', 'Subscription', 'Annual', 2, 0, '2026-12-10', NULL, 'Active', 'Stock-in #20', '2026-12-10 16:01:06+08', 20);
INSERT INTO public.software_licenses VALUES (10, 36, 12, 2, 'Microsoft Office 365 Pro Plus', '2MHJR-V4MR2-V4Z2Y-72MQ7-KC6XK', 'Subscription', 'Annual', 2, 0, '2026-12-10', NULL, 'Active', 'Stock-in #21', '2026-12-10 16:04:27+08', 21);
INSERT INTO public.software_licenses VALUES (11, 36, 12, 2, 'Microsoft Office 365 Pro Plus', 'BFPP-2XG5Y-FG9VH-DVQ2Z-QJRCH', 'Subscription', 'Annual', 2, 0, '2026-12-10', NULL, 'Active', 'Stock-in #22', '2026-12-10 16:07:27+08', 22);
INSERT INTO public.software_licenses VALUES (3, 34, 15, 2, 'Windows 11 Pro', 'YTMG3-N6DKC-DKB77-7M9GH-8HVX7', 'Volume', 'One-Time', 5, 0, '2026-12-10', '2028-12-10', 'Active', 'Stock-in #13', '2026-12-10 15:15:54+08', NULL);
INSERT INTO public.software_licenses VALUES (2, 35, 15, 2, 'Windows 11 Pro N', '2B87N-8KFHP-DKV6R-Y2C8J-PKCKT', 'Volume', 'One-Time', 5, 1, '2026-12-10', '2027-12-10', 'Active', NULL, '2026-12-10 13:59:43+08', NULL);


--
-- Name: software_licenses_id_seq; Type: SEQUENCE SET; Schema: public; Owner: chologic.tech
--

SELECT pg_catalog.setval('public.software_licenses_id_seq', 11, true);


--
-- Name: software_licenses software_licenses_pkey; Type: CONSTRAINT; Schema: public; Owner: chologic.tech
--

ALTER TABLE ONLY public.software_licenses
    ADD CONSTRAINT software_licenses_pkey PRIMARY KEY (id);


--
-- Name: software_licenses_license_key_lower_unique; Type: INDEX; Schema: public; Owner: chologic.tech
--

CREATE UNIQUE INDEX software_licenses_license_key_lower_unique ON public.software_licenses USING btree (lower(btrim((license_key)::text))) WHERE ((license_key IS NOT NULL) AND (btrim((license_key)::text) <> ''::text));


--
-- Name: software_licenses software_licenses_item_id_foreign; Type: FK CONSTRAINT; Schema: public; Owner: chologic.tech
--

ALTER TABLE ONLY public.software_licenses
    ADD CONSTRAINT software_licenses_item_id_foreign FOREIGN KEY (item_id) REFERENCES public.item_masterlist(id) ON DELETE SET NULL;


--
-- Name: software_licenses software_licenses_property_id_foreign; Type: FK CONSTRAINT; Schema: public; Owner: chologic.tech
--

ALTER TABLE ONLY public.software_licenses
    ADD CONSTRAINT software_licenses_property_id_foreign FOREIGN KEY (property_id) REFERENCES public.properties(id) ON DELETE SET NULL;


--
-- Name: software_licenses software_licenses_stock_in_log_id_foreign; Type: FK CONSTRAINT; Schema: public; Owner: chologic.tech
--

ALTER TABLE ONLY public.software_licenses
    ADD CONSTRAINT software_licenses_stock_in_log_id_foreign FOREIGN KEY (stock_in_log_id) REFERENCES public.stock_in_logs(id) ON DELETE SET NULL;


--
-- Name: software_licenses software_licenses_supplier_id_foreign; Type: FK CONSTRAINT; Schema: public; Owner: chologic.tech
--

ALTER TABLE ONLY public.software_licenses
    ADD CONSTRAINT software_licenses_supplier_id_foreign FOREIGN KEY (supplier_id) REFERENCES public.suppliers(id) ON DELETE SET NULL;


--
-- PostgreSQL database dump complete
--

\unrestrict AHra7UvRcBo63tXgetOO4KBnQIi8P1ECPNCvaNYV9qfwr9ya1kU7iJl2mq37Rp9

