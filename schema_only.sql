--
-- PostgreSQL database dump
--

\restrict 7Y5LNgsq5KRkKUQbg2esQesvkggfIo3vUc4R2woZQ8oA7gkaidasBCVhdmCzMGI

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

--
-- Name: fn_process_inventory_transfer(); Type: FUNCTION; Schema: public; Owner: chologic.tech
--

CREATE FUNCTION public.fn_process_inventory_transfer() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
    UPDATE public.property_inventory
    SET qty = qty - NEW.quantity
    WHERE property_id = NEW.from_property_id AND item_id = NEW.item_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Source property (ID %) does not have stock entry for Item ID %', NEW.from_property_id, NEW.item_id;
    END IF;

    INSERT INTO public.property_inventory (property_id, item_id, qty)
    VALUES (NEW.to_property_id, NEW.item_id, NEW.quantity)
    ON CONFLICT (property_id, item_id)
    DO UPDATE SET qty = public.property_inventory.qty + EXCLUDED.qty;

    RETURN NEW;
END;
$$;


ALTER FUNCTION public.fn_process_inventory_transfer() OWNER TO "chologic.tech";

--
-- Name: fn_process_release_fulfillment(); Type: FUNCTION; Schema: public; Owner: chologic.tech
--

CREATE FUNCTION public.fn_process_release_fulfillment() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
DECLARE
    v_property_id INT;
BEGIN
    SELECT property_id INTO v_property_id
    FROM public.requisitions r
    JOIN public.release_items ri ON ri.requisition_id = r.id
    WHERE ri.id = NEW.release_id;

    UPDATE public.main_inventory
    SET stockout = stockout + NEW.released_qty,
        qty = qty - NEW.released_qty,
        last_updated = CURRENT_TIMESTAMP
    WHERE item_id = NEW.item_id;

    INSERT INTO public.property_inventory (property_id, item_id, qty)
    VALUES (v_property_id, NEW.item_id, NEW.released_qty)
    ON CONFLICT (property_id, item_id)
    DO UPDATE SET qty = public.property_inventory.qty + EXCLUDED.qty;

    IF NEW.asset_unit_id IS NOT NULL THEN
        UPDATE public.asset_units
        SET property_id = v_property_id,
            status = 'Deployed'
        WHERE id = NEW.asset_unit_id;
    END IF;

    UPDATE public.requisition_items
    SET fulfilled_qty = fulfilled_qty + NEW.released_qty
    WHERE requisition_id = (SELECT requisition_id FROM public.release_items WHERE id = NEW.release_id)
      AND item_id = NEW.item_id;

    RETURN NEW;
END;
$$;


ALTER FUNCTION public.fn_process_release_fulfillment() OWNER TO "chologic.tech";

--
-- Name: fn_process_stock_in(); Type: FUNCTION; Schema: public; Owner: chologic.tech
--

CREATE FUNCTION public.fn_process_stock_in() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
    IF NEW.property_id IS NULL THEN
        -- Central Warehouse Stock-in
        INSERT INTO public.main_inventory (previous_rf_num, rf_num, item_id, stockin, qty, last_updated)
        VALUES (NULL, NEW.rf_number, NEW.item_id, NEW.quantity, NEW.quantity, CURRENT_TIMESTAMP)
        ON CONFLICT (item_id)
        DO UPDATE SET
            previous_rf_num = public.main_inventory.rf_num,
            rf_num = EXCLUDED.rf_num,
            stockin = public.main_inventory.stockin + EXCLUDED.stockin,
            qty = public.main_inventory.qty + EXCLUDED.qty,
            last_updated = CURRENT_TIMESTAMP;
    ELSE
        -- Property Inventory Stock-in (keeps 1 row per property_id + item_id, tracks RF & Previous RF)
        INSERT INTO public.property_inventory (property_id, item_id, qty, rf_num, previous_rf_num, last_updated)
        VALUES (NEW.property_id, NEW.item_id, NEW.quantity, NEW.rf_number, NULL, CURRENT_TIMESTAMP)
        ON CONFLICT (property_id, item_id)
        DO UPDATE SET
            previous_rf_num = CASE
                WHEN EXCLUDED.rf_num IS NOT NULL
                     AND public.property_inventory.rf_num IS DISTINCT FROM EXCLUDED.rf_num
                THEN public.property_inventory.rf_num
                ELSE public.property_inventory.previous_rf_num
            END,
            rf_num = COALESCE(EXCLUDED.rf_num, public.property_inventory.rf_num),
            qty = public.property_inventory.qty + EXCLUDED.qty,
            last_updated = CURRENT_TIMESTAMP;
    END IF;

    RETURN NEW;
END;
$$;


ALTER FUNCTION public.fn_process_stock_in() OWNER TO "chologic.tech";

--
-- Name: fn_update_timestamp(); Type: FUNCTION; Schema: public; Owner: chologic.tech
--

CREATE FUNCTION public.fn_update_timestamp() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
    NEW.updated_at = CURRENT_TIMESTAMP;
    RETURN NEW;
END;
$$;


ALTER FUNCTION public.fn_update_timestamp() OWNER TO "chologic.tech";

SET default_tablespace = '';

SET default_table_access_method = heap;

--
-- Name: asset_units; Type: TABLE; Schema: public; Owner: chologic.tech
--

CREATE TABLE public.asset_units (
    id integer NOT NULL,
    item_id integer NOT NULL,
    supplier_id integer,
    serial_number character varying(100) NOT NULL,
    status character varying(50) DEFAULT 'Available'::character varying,
    property_id integer,
    date_received timestamp with time zone DEFAULT CURRENT_TIMESTAMP,
    location_id integer,
    stock_in_log_id integer
);


ALTER TABLE public.asset_units OWNER TO "chologic.tech";

--
-- Name: TABLE asset_units; Type: COMMENT; Schema: public; Owner: chologic.tech
--

COMMENT ON TABLE public.asset_units IS 'Individual physical serialized assets (laptops, servers, switches) tracked by unique serial numbers.';


--
-- Name: asset_units_id_seq; Type: SEQUENCE; Schema: public; Owner: chologic.tech
--

CREATE SEQUENCE public.asset_units_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


ALTER SEQUENCE public.asset_units_id_seq OWNER TO "chologic.tech";

--
-- Name: asset_units_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: chologic.tech
--

ALTER SEQUENCE public.asset_units_id_seq OWNED BY public.asset_units.id;


--
-- Name: audit_logs; Type: TABLE; Schema: public; Owner: chologic.tech
--

CREATE TABLE public.audit_logs (
    id integer NOT NULL,
    user_id integer,
    action_type character varying(50) NOT NULL,
    table_name character varying(50) NOT NULL,
    record_id integer,
    description text,
    created_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP
);


ALTER TABLE public.audit_logs OWNER TO "chologic.tech";

--
-- Name: TABLE audit_logs; Type: COMMENT; Schema: public; Owner: chologic.tech
--

COMMENT ON TABLE public.audit_logs IS 'System compliance audit log capturing user actions across data models.';


--
-- Name: audit_logs_id_seq; Type: SEQUENCE; Schema: public; Owner: chologic.tech
--

CREATE SEQUENCE public.audit_logs_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


ALTER SEQUENCE public.audit_logs_id_seq OWNER TO "chologic.tech";

--
-- Name: audit_logs_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: chologic.tech
--

ALTER SEQUENCE public.audit_logs_id_seq OWNED BY public.audit_logs.id;


--
-- Name: brands; Type: TABLE; Schema: public; Owner: chologic.tech
--

CREATE TABLE public.brands (
    id integer NOT NULL,
    name character varying(50) NOT NULL
);


ALTER TABLE public.brands OWNER TO "chologic.tech";

--
-- Name: TABLE brands; Type: COMMENT; Schema: public; Owner: chologic.tech
--

COMMENT ON TABLE public.brands IS 'Lookup table for hardware and equipment manufacturers/brands.';


--
-- Name: brands_id_seq; Type: SEQUENCE; Schema: public; Owner: chologic.tech
--

CREATE SEQUENCE public.brands_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


ALTER SEQUENCE public.brands_id_seq OWNER TO "chologic.tech";

--
-- Name: brands_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: chologic.tech
--

ALTER SEQUENCE public.brands_id_seq OWNED BY public.brands.id;


--
-- Name: cache; Type: TABLE; Schema: public; Owner: chologic.tech
--

CREATE TABLE public.cache (
    key character varying(255) NOT NULL,
    value text NOT NULL,
    expiration bigint NOT NULL
);


ALTER TABLE public.cache OWNER TO "chologic.tech";

--
-- Name: TABLE cache; Type: COMMENT; Schema: public; Owner: chologic.tech
--

COMMENT ON TABLE public.cache IS 'Application key-value cache layer.';


--
-- Name: cache_locks; Type: TABLE; Schema: public; Owner: chologic.tech
--

CREATE TABLE public.cache_locks (
    key character varying(255) NOT NULL,
    owner character varying(255) NOT NULL,
    expiration bigint NOT NULL
);


ALTER TABLE public.cache_locks OWNER TO "chologic.tech";

--
-- Name: TABLE cache_locks; Type: COMMENT; Schema: public; Owner: chologic.tech
--

COMMENT ON TABLE public.cache_locks IS 'Distributed mutex locks for backend tasks.';


--
-- Name: categories; Type: TABLE; Schema: public; Owner: chologic.tech
--

CREATE TABLE public.categories (
    id integer NOT NULL,
    name character varying(100) NOT NULL
);


ALTER TABLE public.categories OWNER TO "chologic.tech";

--
-- Name: TABLE categories; Type: COMMENT; Schema: public; Owner: chologic.tech
--

COMMENT ON TABLE public.categories IS 'Broad category classifications for catalog items and assets.';


--
-- Name: categories_id_seq; Type: SEQUENCE; Schema: public; Owner: chologic.tech
--

CREATE SEQUENCE public.categories_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


ALTER SEQUENCE public.categories_id_seq OWNER TO "chologic.tech";

--
-- Name: categories_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: chologic.tech
--

ALTER SEQUENCE public.categories_id_seq OWNED BY public.categories.id;


--
-- Name: failed_jobs; Type: TABLE; Schema: public; Owner: chologic.tech
--

CREATE TABLE public.failed_jobs (
    id bigint NOT NULL,
    uuid character varying(255) NOT NULL,
    connection character varying(255) NOT NULL,
    queue character varying(255) NOT NULL,
    payload text NOT NULL,
    exception text NOT NULL,
    failed_at timestamp(0) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


ALTER TABLE public.failed_jobs OWNER TO "chologic.tech";

--
-- Name: TABLE failed_jobs; Type: COMMENT; Schema: public; Owner: chologic.tech
--

COMMENT ON TABLE public.failed_jobs IS 'Dead-letter queue for failed backend worker processes.';


--
-- Name: failed_jobs_id_seq; Type: SEQUENCE; Schema: public; Owner: chologic.tech
--

CREATE SEQUENCE public.failed_jobs_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


ALTER SEQUENCE public.failed_jobs_id_seq OWNER TO "chologic.tech";

--
-- Name: failed_jobs_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: chologic.tech
--

ALTER SEQUENCE public.failed_jobs_id_seq OWNED BY public.failed_jobs.id;


--
-- Name: inventory_adjustments; Type: TABLE; Schema: public; Owner: chologic.tech
--

CREATE TABLE public.inventory_adjustments (
    id integer NOT NULL,
    item_id integer NOT NULL,
    property_id integer,
    old_qty integer NOT NULL,
    new_qty integer NOT NULL,
    adjusted_qty integer GENERATED ALWAYS AS ((new_qty - old_qty)) STORED,
    adjusted_by integer,
    reason_code character varying(50) NOT NULL,
    remarks text,
    created_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT inventory_adjustments_new_qty_check CHECK ((new_qty >= 0)),
    CONSTRAINT inventory_adjustments_old_qty_check CHECK ((old_qty >= 0))
);


ALTER TABLE public.inventory_adjustments OWNER TO "chologic.tech";

--
-- Name: TABLE inventory_adjustments; Type: COMMENT; Schema: public; Owner: chologic.tech
--

COMMENT ON TABLE public.inventory_adjustments IS 'Physical inventory audit corrections, damage write-offs, and discrepancy logs.';


--
-- Name: inventory_adjustments_id_seq; Type: SEQUENCE; Schema: public; Owner: chologic.tech
--

CREATE SEQUENCE public.inventory_adjustments_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


ALTER SEQUENCE public.inventory_adjustments_id_seq OWNER TO "chologic.tech";

--
-- Name: inventory_adjustments_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: chologic.tech
--

ALTER SEQUENCE public.inventory_adjustments_id_seq OWNED BY public.inventory_adjustments.id;


--
-- Name: inventory_transfers; Type: TABLE; Schema: public; Owner: chologic.tech
--

CREATE TABLE public.inventory_transfers (
    id integer NOT NULL,
    transfer_number character varying(50) NOT NULL,
    item_id integer NOT NULL,
    from_property_id integer NOT NULL,
    to_property_id integer NOT NULL,
    quantity integer NOT NULL,
    transferred_by integer,
    transfer_date timestamp with time zone DEFAULT CURRENT_TIMESTAMP,
    status character varying(50) DEFAULT 'Completed'::character varying,
    remarks text,
    CONSTRAINT chk_different_properties CHECK ((from_property_id <> to_property_id)),
    CONSTRAINT inventory_transfers_quantity_check CHECK ((quantity > 0))
);


ALTER TABLE public.inventory_transfers OWNER TO "chologic.tech";

--
-- Name: TABLE inventory_transfers; Type: COMMENT; Schema: public; Owner: chologic.tech
--

COMMENT ON TABLE public.inventory_transfers IS 'Ledger for inter-property transfers of stock and assets.';


--
-- Name: inventory_transfers_id_seq; Type: SEQUENCE; Schema: public; Owner: chologic.tech
--

CREATE SEQUENCE public.inventory_transfers_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


ALTER SEQUENCE public.inventory_transfers_id_seq OWNER TO "chologic.tech";

--
-- Name: inventory_transfers_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: chologic.tech
--

ALTER SEQUENCE public.inventory_transfers_id_seq OWNED BY public.inventory_transfers.id;


--
-- Name: item_deployment_items; Type: TABLE; Schema: public; Owner: chologic.tech
--

CREATE TABLE public.item_deployment_items (
    id bigint NOT NULL,
    deployment_id bigint NOT NULL,
    item_id bigint NOT NULL,
    asset_unit_id bigint,
    quantity integer DEFAULT 1 NOT NULL,
    returned_qty integer DEFAULT 0 NOT NULL,
    status character varying(50) DEFAULT 'Pending'::character varying NOT NULL,
    CONSTRAINT chk_deployment_items_qty_positive CHECK ((quantity > 0)),
    CONSTRAINT chk_deployment_items_returned_nonneg CHECK ((returned_qty >= 0))
);


ALTER TABLE public.item_deployment_items OWNER TO "chologic.tech";

--
-- Name: item_deployment_items_id_seq; Type: SEQUENCE; Schema: public; Owner: chologic.tech
--

CREATE SEQUENCE public.item_deployment_items_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


ALTER SEQUENCE public.item_deployment_items_id_seq OWNER TO "chologic.tech";

--
-- Name: item_deployment_items_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: chologic.tech
--

ALTER SEQUENCE public.item_deployment_items_id_seq OWNED BY public.item_deployment_items.id;


--
-- Name: item_deployments; Type: TABLE; Schema: public; Owner: chologic.tech
--

CREATE TABLE public.item_deployments (
    id bigint NOT NULL,
    reference_no character varying(50) NOT NULL,
    property_id bigint,
    location_id bigint,
    assigned_to character varying(150),
    deployed_by bigint,
    record_type character varying(20) DEFAULT 'Deployment'::character varying NOT NULL,
    status character varying(30) DEFAULT 'Deployed'::character varying NOT NULL,
    expected_return_date date,
    returned_at timestamp(0) with time zone,
    remarks text,
    created_at timestamp(0) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


ALTER TABLE public.item_deployments OWNER TO "chologic.tech";

--
-- Name: item_deployments_id_seq; Type: SEQUENCE; Schema: public; Owner: chologic.tech
--

CREATE SEQUENCE public.item_deployments_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


ALTER SEQUENCE public.item_deployments_id_seq OWNER TO "chologic.tech";

--
-- Name: item_deployments_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: chologic.tech
--

ALTER SEQUENCE public.item_deployments_id_seq OWNED BY public.item_deployments.id;


--
-- Name: item_masterlist; Type: TABLE; Schema: public; Owner: chologic.tech
--

CREATE TABLE public.item_masterlist (
    id integer CONSTRAINT item_masterlist_new_id_not_null1 NOT NULL,
    sku_id integer,
    item_name character varying(255) CONSTRAINT item_masterlist_new_item_name_not_null1 NOT NULL,
    uom_id integer,
    brand_id integer,
    model_id integer,
    category_id integer,
    description text,
    created_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP,
    updated_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP
);


ALTER TABLE public.item_masterlist OWNER TO "chologic.tech";

--
-- Name: item_masterlist_new_id_seq1; Type: SEQUENCE; Schema: public; Owner: chologic.tech
--

ALTER TABLE public.item_masterlist ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.item_masterlist_new_id_seq1
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: job_batches; Type: TABLE; Schema: public; Owner: chologic.tech
--

CREATE TABLE public.job_batches (
    id character varying(255) NOT NULL,
    name character varying(255) NOT NULL,
    total_jobs integer NOT NULL,
    pending_jobs integer NOT NULL,
    failed_jobs integer NOT NULL,
    failed_job_ids text NOT NULL,
    options text,
    cancelled_at integer,
    created_at integer NOT NULL,
    finished_at integer
);


ALTER TABLE public.job_batches OWNER TO "chologic.tech";

--
-- Name: TABLE job_batches; Type: COMMENT; Schema: public; Owner: chologic.tech
--

COMMENT ON TABLE public.job_batches IS 'Batch background job execution tracker.';


--
-- Name: jobs; Type: TABLE; Schema: public; Owner: chologic.tech
--

CREATE TABLE public.jobs (
    id bigint NOT NULL,
    queue character varying(255) NOT NULL,
    payload text NOT NULL,
    attempts smallint NOT NULL,
    reserved_at integer,
    available_at integer NOT NULL,
    created_at integer NOT NULL
);


ALTER TABLE public.jobs OWNER TO "chologic.tech";

--
-- Name: TABLE jobs; Type: COMMENT; Schema: public; Owner: chologic.tech
--

COMMENT ON TABLE public.jobs IS 'Background job queue worker store.';


--
-- Name: jobs_id_seq; Type: SEQUENCE; Schema: public; Owner: chologic.tech
--

CREATE SEQUENCE public.jobs_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


ALTER SEQUENCE public.jobs_id_seq OWNER TO "chologic.tech";

--
-- Name: jobs_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: chologic.tech
--

ALTER SEQUENCE public.jobs_id_seq OWNED BY public.jobs.id;


--
-- Name: locations; Type: TABLE; Schema: public; Owner: chologic.tech
--

CREATE TABLE public.locations (
    id integer NOT NULL,
    name character varying(100) NOT NULL,
    property_id integer
);


ALTER TABLE public.locations OWNER TO "chologic.tech";

--
-- Name: TABLE locations; Type: COMMENT; Schema: public; Owner: chologic.tech
--

COMMENT ON TABLE public.locations IS 'Lookup table for specific physical storage locations or rooms.';


--
-- Name: locations_id_seq; Type: SEQUENCE; Schema: public; Owner: chologic.tech
--

CREATE SEQUENCE public.locations_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


ALTER SEQUENCE public.locations_id_seq OWNER TO "chologic.tech";

--
-- Name: locations_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: chologic.tech
--

ALTER SEQUENCE public.locations_id_seq OWNED BY public.locations.id;


--
-- Name: main_inventory; Type: TABLE; Schema: public; Owner: chologic.tech
--

CREATE TABLE public.main_inventory (
    id integer NOT NULL,
    rf_num character varying(25) NOT NULL,
    item_id integer NOT NULL,
    stockin integer DEFAULT 0,
    qty integer DEFAULT 0,
    parstock integer DEFAULT 0,
    stockout integer DEFAULT 0,
    last_updated timestamp with time zone DEFAULT CURRENT_TIMESTAMP,
    previous_rf_num character varying(25)
);


ALTER TABLE public.main_inventory OWNER TO "chologic.tech";

--
-- Name: TABLE main_inventory; Type: COMMENT; Schema: public; Owner: chologic.tech
--

COMMENT ON TABLE public.main_inventory IS 'Central warehouse stock balance monitoring and baseline par stock levels.';


--
-- Name: main_inventory_id_seq; Type: SEQUENCE; Schema: public; Owner: chologic.tech
--

CREATE SEQUENCE public.main_inventory_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


ALTER SEQUENCE public.main_inventory_id_seq OWNER TO "chologic.tech";

--
-- Name: main_inventory_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: chologic.tech
--

ALTER SEQUENCE public.main_inventory_id_seq OWNED BY public.main_inventory.id;


--
-- Name: migrations; Type: TABLE; Schema: public; Owner: chologic.tech
--

CREATE TABLE public.migrations (
    id integer NOT NULL,
    migration character varying(255) NOT NULL,
    batch integer NOT NULL
);


ALTER TABLE public.migrations OWNER TO "chologic.tech";

--
-- Name: TABLE migrations; Type: COMMENT; Schema: public; Owner: chologic.tech
--

COMMENT ON TABLE public.migrations IS 'Database version migration history log.';


--
-- Name: migrations_id_seq; Type: SEQUENCE; Schema: public; Owner: chologic.tech
--

CREATE SEQUENCE public.migrations_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


ALTER SEQUENCE public.migrations_id_seq OWNER TO "chologic.tech";

--
-- Name: migrations_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: chologic.tech
--

ALTER SEQUENCE public.migrations_id_seq OWNED BY public.migrations.id;


--
-- Name: model_has_permissions; Type: TABLE; Schema: public; Owner: chologic.tech
--

CREATE TABLE public.model_has_permissions (
    permission_id bigint NOT NULL,
    model_type character varying(255) NOT NULL,
    model_id bigint NOT NULL
);


ALTER TABLE public.model_has_permissions OWNER TO "chologic.tech";

--
-- Name: model_has_roles; Type: TABLE; Schema: public; Owner: chologic.tech
--

CREATE TABLE public.model_has_roles (
    role_id bigint NOT NULL,
    model_type character varying(255) NOT NULL,
    model_id bigint NOT NULL
);


ALTER TABLE public.model_has_roles OWNER TO "chologic.tech";

--
-- Name: models; Type: TABLE; Schema: public; Owner: chologic.tech
--

CREATE TABLE public.models (
    id integer NOT NULL,
    name character varying(100) NOT NULL,
    brand_id integer NOT NULL,
    updated_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP
);


ALTER TABLE public.models OWNER TO "chologic.tech";

--
-- Name: TABLE models; Type: COMMENT; Schema: public; Owner: chologic.tech
--

COMMENT ON TABLE public.models IS 'Lookup table for equipment hardware model designations.';


--
-- Name: models_id_seq; Type: SEQUENCE; Schema: public; Owner: chologic.tech
--

CREATE SEQUENCE public.models_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


ALTER SEQUENCE public.models_id_seq OWNER TO "chologic.tech";

--
-- Name: models_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: chologic.tech
--

ALTER SEQUENCE public.models_id_seq OWNED BY public.models.id;


--
-- Name: permissions; Type: TABLE; Schema: public; Owner: chologic.tech
--

CREATE TABLE public.permissions (
    id bigint NOT NULL,
    name character varying(255) NOT NULL,
    guard_name character varying(255) NOT NULL,
    created_at timestamp(0) without time zone,
    updated_at timestamp(0) without time zone,
    description text
);


ALTER TABLE public.permissions OWNER TO "chologic.tech";

--
-- Name: permissions_id_seq; Type: SEQUENCE; Schema: public; Owner: chologic.tech
--

CREATE SEQUENCE public.permissions_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


ALTER SEQUENCE public.permissions_id_seq OWNER TO "chologic.tech";

--
-- Name: permissions_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: chologic.tech
--

ALTER SEQUENCE public.permissions_id_seq OWNED BY public.permissions.id;


--
-- Name: properties; Type: TABLE; Schema: public; Owner: chologic.tech
--

CREATE TABLE public.properties (
    id integer NOT NULL,
    name character varying(100) NOT NULL
);


ALTER TABLE public.properties OWNER TO "chologic.tech";

--
-- Name: TABLE properties; Type: COMMENT; Schema: public; Owner: chologic.tech
--

COMMENT ON TABLE public.properties IS 'Master list of company-owned properties, resorts, offices, or remote branches.';


--
-- Name: properties_id_seq; Type: SEQUENCE; Schema: public; Owner: chologic.tech
--

CREATE SEQUENCE public.properties_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


ALTER SEQUENCE public.properties_id_seq OWNER TO "chologic.tech";

--
-- Name: properties_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: chologic.tech
--

ALTER SEQUENCE public.properties_id_seq OWNED BY public.properties.id;


--
-- Name: property_inventory; Type: TABLE; Schema: public; Owner: chologic.tech
--

CREATE TABLE public.property_inventory (
    id integer NOT NULL,
    property_id integer,
    item_id integer,
    qty integer DEFAULT 0,
    rf_num character varying(100),
    previous_rf_num character varying(100),
    last_updated timestamp with time zone DEFAULT CURRENT_TIMESTAMP,
    parstock integer DEFAULT 0 NOT NULL,
    CONSTRAINT chk_property_inventory_parstock_nonneg CHECK ((parstock >= 0))
);


ALTER TABLE public.property_inventory OWNER TO "chologic.tech";

--
-- Name: TABLE property_inventory; Type: COMMENT; Schema: public; Owner: chologic.tech
--

COMMENT ON TABLE public.property_inventory IS 'Quantities of non-serialized bulk items and stock held across properties.';


--
-- Name: property_inventory_id_seq; Type: SEQUENCE; Schema: public; Owner: chologic.tech
--

CREATE SEQUENCE public.property_inventory_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


ALTER SEQUENCE public.property_inventory_id_seq OWNER TO "chologic.tech";

--
-- Name: property_inventory_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: chologic.tech
--

ALTER SEQUENCE public.property_inventory_id_seq OWNED BY public.property_inventory.id;


--
-- Name: release_item_details; Type: TABLE; Schema: public; Owner: chologic.tech
--

CREATE TABLE public.release_item_details (
    id integer NOT NULL,
    release_id integer,
    item_id integer,
    released_qty integer NOT NULL,
    asset_unit_id integer
);


ALTER TABLE public.release_item_details OWNER TO "chologic.tech";

--
-- Name: TABLE release_item_details; Type: COMMENT; Schema: public; Owner: chologic.tech
--

COMMENT ON TABLE public.release_item_details IS 'Detailed line items issued in a release, mapping directly to specific serial numbers if applicable.';


--
-- Name: release_item_details_id_seq; Type: SEQUENCE; Schema: public; Owner: chologic.tech
--

CREATE SEQUENCE public.release_item_details_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


ALTER SEQUENCE public.release_item_details_id_seq OWNER TO "chologic.tech";

--
-- Name: release_item_details_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: chologic.tech
--

ALTER SEQUENCE public.release_item_details_id_seq OWNED BY public.release_item_details.id;


--
-- Name: release_items; Type: TABLE; Schema: public; Owner: chologic.tech
--

CREATE TABLE public.release_items (
    id integer NOT NULL,
    requisition_id integer,
    released_by integer,
    released_date timestamp with time zone DEFAULT CURRENT_TIMESTAMP,
    remarks text
);


ALTER TABLE public.release_items OWNER TO "chologic.tech";

--
-- Name: TABLE release_items; Type: COMMENT; Schema: public; Owner: chologic.tech
--

COMMENT ON TABLE public.release_items IS 'Warehouse dispatch header generated when requested items are fulfilled.';


--
-- Name: release_items_id_seq; Type: SEQUENCE; Schema: public; Owner: chologic.tech
--

CREATE SEQUENCE public.release_items_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


ALTER SEQUENCE public.release_items_id_seq OWNER TO "chologic.tech";

--
-- Name: release_items_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: chologic.tech
--

ALTER SEQUENCE public.release_items_id_seq OWNED BY public.release_items.id;


--
-- Name: requisition_items; Type: TABLE; Schema: public; Owner: chologic.tech
--

CREATE TABLE public.requisition_items (
    id integer NOT NULL,
    requisition_id integer,
    item_id integer NOT NULL,
    requested_qty integer NOT NULL,
    approved_qty integer DEFAULT 0,
    fulfilled_qty integer DEFAULT 0
);


ALTER TABLE public.requisition_items OWNER TO "chologic.tech";

--
-- Name: TABLE requisition_items; Type: COMMENT; Schema: public; Owner: chologic.tech
--

COMMENT ON TABLE public.requisition_items IS 'Line items requested in a stock requisition with requested/approved/fulfilled tracking.';


--
-- Name: requisition_items_id_seq; Type: SEQUENCE; Schema: public; Owner: chologic.tech
--

CREATE SEQUENCE public.requisition_items_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


ALTER SEQUENCE public.requisition_items_id_seq OWNER TO "chologic.tech";

--
-- Name: requisition_items_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: chologic.tech
--

ALTER SEQUENCE public.requisition_items_id_seq OWNED BY public.requisition_items.id;


--
-- Name: requisitions; Type: TABLE; Schema: public; Owner: chologic.tech
--

CREATE TABLE public.requisitions (
    id integer NOT NULL,
    rf_number character varying(20) NOT NULL,
    property_id integer,
    requested_by integer,
    status integer DEFAULT 1,
    request_date timestamp with time zone DEFAULT CURRENT_TIMESTAMP,
    notes text
);


ALTER TABLE public.requisitions OWNER TO "chologic.tech";

--
-- Name: TABLE requisitions; Type: COMMENT; Schema: public; Owner: chologic.tech
--

COMMENT ON TABLE public.requisitions IS 'Header records for material requisition requests submitted by properties.';


--
-- Name: requisitions_id_seq; Type: SEQUENCE; Schema: public; Owner: chologic.tech
--

CREATE SEQUENCE public.requisitions_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


ALTER SEQUENCE public.requisitions_id_seq OWNER TO "chologic.tech";

--
-- Name: requisitions_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: chologic.tech
--

ALTER SEQUENCE public.requisitions_id_seq OWNED BY public.requisitions.id;


--
-- Name: requisitions_status; Type: TABLE; Schema: public; Owner: chologic.tech
--

CREATE TABLE public.requisitions_status (
    id integer NOT NULL,
    name character varying(50) NOT NULL
);


ALTER TABLE public.requisitions_status OWNER TO "chologic.tech";

--
-- Name: TABLE requisitions_status; Type: COMMENT; Schema: public; Owner: chologic.tech
--

COMMENT ON TABLE public.requisitions_status IS 'Workflow status values for stock requisitions (Pending, Approved, Fulfilled, etc.).';


--
-- Name: requisitions_status_id_seq; Type: SEQUENCE; Schema: public; Owner: chologic.tech
--

CREATE SEQUENCE public.requisitions_status_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


ALTER SEQUENCE public.requisitions_status_id_seq OWNER TO "chologic.tech";

--
-- Name: requisitions_status_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: chologic.tech
--

ALTER SEQUENCE public.requisitions_status_id_seq OWNED BY public.requisitions_status.id;


--
-- Name: role_has_permissions; Type: TABLE; Schema: public; Owner: chologic.tech
--

CREATE TABLE public.role_has_permissions (
    permission_id bigint NOT NULL,
    role_id bigint NOT NULL
);


ALTER TABLE public.role_has_permissions OWNER TO "chologic.tech";

--
-- Name: roles; Type: TABLE; Schema: public; Owner: chologic.tech
--

CREATE TABLE public.roles (
    id integer NOT NULL,
    name character varying(50) NOT NULL,
    description text,
    guard_name character varying(255) DEFAULT 'web'::character varying NOT NULL,
    created_at timestamp(0) without time zone,
    updated_at timestamp(0) without time zone
);


ALTER TABLE public.roles OWNER TO "chologic.tech";

--
-- Name: TABLE roles; Type: COMMENT; Schema: public; Owner: chologic.tech
--

COMMENT ON TABLE public.roles IS 'User authorization roles for access control and permissions.';


--
-- Name: roles_id_seq; Type: SEQUENCE; Schema: public; Owner: chologic.tech
--

CREATE SEQUENCE public.roles_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


ALTER SEQUENCE public.roles_id_seq OWNER TO "chologic.tech";

--
-- Name: roles_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: chologic.tech
--

ALTER SEQUENCE public.roles_id_seq OWNED BY public.roles.id;


--
-- Name: sessions; Type: TABLE; Schema: public; Owner: chologic.tech
--

CREATE TABLE public.sessions (
    id character varying(255) NOT NULL,
    user_id bigint,
    ip_address character varying(45),
    user_agent text,
    payload text NOT NULL,
    last_activity integer NOT NULL
);


ALTER TABLE public.sessions OWNER TO "chologic.tech";

--
-- Name: TABLE sessions; Type: COMMENT; Schema: public; Owner: chologic.tech
--

COMMENT ON TABLE public.sessions IS 'Laravel framework web session state storage.';


--
-- Name: sku; Type: TABLE; Schema: public; Owner: chologic.tech
--

CREATE TABLE public.sku (
    id integer NOT NULL,
    sku_code character varying(100) NOT NULL,
    descriptions character varying(255),
    created_at timestamp(0) with time zone,
    updated_at timestamp(0) with time zone
);


ALTER TABLE public.sku OWNER TO "chologic.tech";

--
-- Name: sku_id_seq; Type: SEQUENCE; Schema: public; Owner: chologic.tech
--

CREATE SEQUENCE public.sku_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


ALTER SEQUENCE public.sku_id_seq OWNER TO "chologic.tech";

--
-- Name: sku_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: chologic.tech
--

ALTER SEQUENCE public.sku_id_seq OWNED BY public.sku.id;


--
-- Name: status; Type: TABLE; Schema: public; Owner: chologic.tech
--

CREATE TABLE public.status (
    id integer NOT NULL,
    name character varying(50) NOT NULL
);


ALTER TABLE public.status OWNER TO "chologic.tech";

--
-- Name: TABLE status; Type: COMMENT; Schema: public; Owner: chologic.tech
--

COMMENT ON TABLE public.status IS 'General account and entity status reference values.';


--
-- Name: status_id_seq; Type: SEQUENCE; Schema: public; Owner: chologic.tech
--

CREATE SEQUENCE public.status_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


ALTER SEQUENCE public.status_id_seq OWNER TO "chologic.tech";

--
-- Name: status_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: chologic.tech
--

ALTER SEQUENCE public.status_id_seq OWNED BY public.status.id;


--
-- Name: stock_in_logs; Type: TABLE; Schema: public; Owner: chologic.tech
--

CREATE TABLE public.stock_in_logs (
    id integer NOT NULL,
    item_id integer NOT NULL,
    supplier_id integer,
    property_id integer,
    received_by integer,
    quantity integer NOT NULL,
    rf_number character varying(100),
    invoice_number character varying(100),
    received_date timestamp with time zone DEFAULT CURRENT_TIMESTAMP,
    remarks text,
    CONSTRAINT stock_in_logs_quantity_check CHECK ((quantity > 0))
);


ALTER TABLE public.stock_in_logs OWNER TO "chologic.tech";

--
-- Name: TABLE stock_in_logs; Type: COMMENT; Schema: public; Owner: chologic.tech
--

COMMENT ON TABLE public.stock_in_logs IS 'Immutable transaction ledger for incoming stock deliveries and PO receipts.';


--
-- Name: stock_in_logs_id_seq; Type: SEQUENCE; Schema: public; Owner: chologic.tech
--

CREATE SEQUENCE public.stock_in_logs_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


ALTER SEQUENCE public.stock_in_logs_id_seq OWNER TO "chologic.tech";

--
-- Name: stock_in_logs_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: chologic.tech
--

ALTER SEQUENCE public.stock_in_logs_id_seq OWNED BY public.stock_in_logs.id;


--
-- Name: suppliers; Type: TABLE; Schema: public; Owner: chologic.tech
--

CREATE TABLE public.suppliers (
    id integer NOT NULL,
    name character varying(100) NOT NULL,
    contact_person character varying(100),
    phone_number character varying(50),
    email character varying(100),
    address text
);


ALTER TABLE public.suppliers OWNER TO "chologic.tech";

--
-- Name: TABLE suppliers; Type: COMMENT; Schema: public; Owner: chologic.tech
--

COMMENT ON TABLE public.suppliers IS 'Vendor directory for procurement, warranties, and stock-in tracking.';


--
-- Name: suppliers_id_seq; Type: SEQUENCE; Schema: public; Owner: chologic.tech
--

CREATE SEQUENCE public.suppliers_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


ALTER SEQUENCE public.suppliers_id_seq OWNER TO "chologic.tech";

--
-- Name: suppliers_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: chologic.tech
--

ALTER SEQUENCE public.suppliers_id_seq OWNED BY public.suppliers.id;


--
-- Name: uom; Type: TABLE; Schema: public; Owner: chologic.tech
--

CREATE TABLE public.uom (
    id integer NOT NULL,
    name character varying(50) NOT NULL,
    descriptions text,
    code character varying(20) NOT NULL
);


ALTER TABLE public.uom OWNER TO "chologic.tech";

--
-- Name: uom_id_seq; Type: SEQUENCE; Schema: public; Owner: chologic.tech
--

CREATE SEQUENCE public.uom_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


ALTER SEQUENCE public.uom_id_seq OWNER TO "chologic.tech";

--
-- Name: uom_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: chologic.tech
--

ALTER SEQUENCE public.uom_id_seq OWNED BY public.uom.id;


--
-- Name: users; Type: TABLE; Schema: public; Owner: chologic.tech
--

CREATE TABLE public.users (
    id integer NOT NULL,
    fname character varying(50) NOT NULL,
    lname character varying(50) NOT NULL,
    username character varying(50) NOT NULL,
    email character varying(100) NOT NULL,
    password character varying(255) CONSTRAINT users_password_hash_not_null NOT NULL,
    role_id integer NOT NULL,
    property_id integer NOT NULL,
    user_status character varying(50) DEFAULT 'Active'::character varying CONSTRAINT users_status_not_null NOT NULL,
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    remember_token character varying(100),
    last_login_at timestamp with time zone,
    last_login_ip character varying(45)
);


ALTER TABLE public.users OWNER TO "chologic.tech";

--
-- Name: TABLE users; Type: COMMENT; Schema: public; Owner: chologic.tech
--

COMMENT ON TABLE public.users IS 'System user accounts tied to specific roles and primary property assignments.';


--
-- Name: users_id_seq; Type: SEQUENCE; Schema: public; Owner: chologic.tech
--

CREATE SEQUENCE public.users_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


ALTER SEQUENCE public.users_id_seq OWNER TO "chologic.tech";

--
-- Name: users_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: chologic.tech
--

ALTER SEQUENCE public.users_id_seq OWNED BY public.users.id;


--
-- Name: vw_par_stock_alerts; Type: VIEW; Schema: public; Owner: chologic.tech
--

CREATE VIEW public.vw_par_stock_alerts AS
 SELECT mi.id AS main_inventory_id,
    im.sku_id,
    s.sku_code AS sku,
    im.item_name,
    c.name AS category,
    mi.qty AS current_quantity,
    mi.parstock AS baseline_parstock,
    (mi.parstock - mi.qty) AS deficit_qty,
        CASE
            WHEN (mi.qty = 0) THEN 'OUT OF STOCK'::text
            WHEN (mi.qty < mi.parstock) THEN 'BELOW PAR STOCK'::text
            ELSE 'OPTIMAL'::text
        END AS stock_status
   FROM (((public.main_inventory mi
     JOIN public.item_masterlist im ON ((mi.item_id = im.id)))
     LEFT JOIN public.sku s ON ((im.sku_id = s.id)))
     LEFT JOIN public.categories c ON ((im.category_id = c.id)))
  WHERE (mi.qty <= mi.parstock);


ALTER VIEW public.vw_par_stock_alerts OWNER TO "chologic.tech";

--
-- Name: vw_property_stock_overview; Type: VIEW; Schema: public; Owner: chologic.tech
--

CREATE VIEW public.vw_property_stock_overview AS
 SELECT p.id AS property_id,
    p.name AS property_name,
    i.id AS item_id,
    i.sku_id,
    s.sku_code AS sku,
    i.item_name,
    i.category_id,
    c.name AS category_name,
    i.uom_id,
    COALESCE(uom.name, 'Unit'::character varying) AS uom_name,
    uom.code AS uom_code,
    b.name AS brand_name,
    m.name AS model_name,
    pi.rf_num,
    pi.previous_rf_num,
    COALESCE(pi.qty, 0) AS current_stock,
    pi.last_updated
   FROM (((((((public.properties p
     CROSS JOIN public.item_masterlist i)
     LEFT JOIN public.sku s ON ((i.sku_id = s.id)))
     LEFT JOIN public.categories c ON ((i.category_id = c.id)))
     LEFT JOIN public.uom ON ((i.uom_id = uom.id)))
     LEFT JOIN public.brands b ON ((i.brand_id = b.id)))
     LEFT JOIN public.models m ON ((i.model_id = m.id)))
     LEFT JOIN public.property_inventory pi ON (((pi.property_id = p.id) AND (pi.item_id = i.id))));


ALTER VIEW public.vw_property_stock_overview OWNER TO "chologic.tech";

--
-- Name: vw_serialized_asset_directory; Type: VIEW; Schema: public; Owner: chologic.tech
--

CREATE VIEW public.vw_serialized_asset_directory AS
 SELECT au.id AS asset_id,
    au.serial_number,
    im.sku_id,
    s.sku_code AS sku,
    im.item_name,
    b.name AS brand,
    m.name AS model,
    au.status AS asset_status,
    p.name AS current_property,
    loc.name AS room_location,
    s2.name AS supplier_name,
    au.date_received
   FROM (((((((public.asset_units au
     JOIN public.item_masterlist im ON ((au.item_id = im.id)))
     LEFT JOIN public.sku s ON ((im.sku_id = s.id)))
     LEFT JOIN public.brands b ON ((im.brand_id = b.id)))
     LEFT JOIN public.models m ON ((im.model_id = m.id)))
     LEFT JOIN public.properties p ON ((au.property_id = p.id)))
     LEFT JOIN public.locations loc ON ((au.location_id = loc.id)))
     LEFT JOIN public.suppliers s2 ON ((au.supplier_id = s2.id)));


ALTER VIEW public.vw_serialized_asset_directory OWNER TO "chologic.tech";

--
-- Name: vw_sku_overview; Type: VIEW; Schema: public; Owner: chologic.tech
--

CREATE VIEW public.vw_sku_overview AS
 SELECT s.id AS sku_id,
    s.sku_code,
    s.descriptions,
    s.created_at,
    s.updated_at,
    count(DISTINCT im.id) AS item_masterlist_count,
    count(au.id) AS asset_units_count
   FROM ((public.sku s
     LEFT JOIN public.item_masterlist im ON ((im.sku_id = s.id)))
     LEFT JOIN public.asset_units au ON ((au.item_id = im.id)))
  GROUP BY s.id, s.sku_code, s.descriptions, s.created_at, s.updated_at;


ALTER VIEW public.vw_sku_overview OWNER TO "chologic.tech";

--
-- Name: asset_units id; Type: DEFAULT; Schema: public; Owner: chologic.tech
--

ALTER TABLE ONLY public.asset_units ALTER COLUMN id SET DEFAULT nextval('public.asset_units_id_seq'::regclass);


--
-- Name: audit_logs id; Type: DEFAULT; Schema: public; Owner: chologic.tech
--

ALTER TABLE ONLY public.audit_logs ALTER COLUMN id SET DEFAULT nextval('public.audit_logs_id_seq'::regclass);


--
-- Name: brands id; Type: DEFAULT; Schema: public; Owner: chologic.tech
--

ALTER TABLE ONLY public.brands ALTER COLUMN id SET DEFAULT nextval('public.brands_id_seq'::regclass);


--
-- Name: categories id; Type: DEFAULT; Schema: public; Owner: chologic.tech
--

ALTER TABLE ONLY public.categories ALTER COLUMN id SET DEFAULT nextval('public.categories_id_seq'::regclass);


--
-- Name: failed_jobs id; Type: DEFAULT; Schema: public; Owner: chologic.tech
--

ALTER TABLE ONLY public.failed_jobs ALTER COLUMN id SET DEFAULT nextval('public.failed_jobs_id_seq'::regclass);


--
-- Name: inventory_adjustments id; Type: DEFAULT; Schema: public; Owner: chologic.tech
--

ALTER TABLE ONLY public.inventory_adjustments ALTER COLUMN id SET DEFAULT nextval('public.inventory_adjustments_id_seq'::regclass);


--
-- Name: inventory_transfers id; Type: DEFAULT; Schema: public; Owner: chologic.tech
--

ALTER TABLE ONLY public.inventory_transfers ALTER COLUMN id SET DEFAULT nextval('public.inventory_transfers_id_seq'::regclass);


--
-- Name: item_deployment_items id; Type: DEFAULT; Schema: public; Owner: chologic.tech
--

ALTER TABLE ONLY public.item_deployment_items ALTER COLUMN id SET DEFAULT nextval('public.item_deployment_items_id_seq'::regclass);


--
-- Name: item_deployments id; Type: DEFAULT; Schema: public; Owner: chologic.tech
--

ALTER TABLE ONLY public.item_deployments ALTER COLUMN id SET DEFAULT nextval('public.item_deployments_id_seq'::regclass);


--
-- Name: jobs id; Type: DEFAULT; Schema: public; Owner: chologic.tech
--

ALTER TABLE ONLY public.jobs ALTER COLUMN id SET DEFAULT nextval('public.jobs_id_seq'::regclass);


--
-- Name: locations id; Type: DEFAULT; Schema: public; Owner: chologic.tech
--

ALTER TABLE ONLY public.locations ALTER COLUMN id SET DEFAULT nextval('public.locations_id_seq'::regclass);


--
-- Name: main_inventory id; Type: DEFAULT; Schema: public; Owner: chologic.tech
--

ALTER TABLE ONLY public.main_inventory ALTER COLUMN id SET DEFAULT nextval('public.main_inventory_id_seq'::regclass);


--
-- Name: migrations id; Type: DEFAULT; Schema: public; Owner: chologic.tech
--

ALTER TABLE ONLY public.migrations ALTER COLUMN id SET DEFAULT nextval('public.migrations_id_seq'::regclass);


--
-- Name: models id; Type: DEFAULT; Schema: public; Owner: chologic.tech
--

ALTER TABLE ONLY public.models ALTER COLUMN id SET DEFAULT nextval('public.models_id_seq'::regclass);


--
-- Name: permissions id; Type: DEFAULT; Schema: public; Owner: chologic.tech
--

ALTER TABLE ONLY public.permissions ALTER COLUMN id SET DEFAULT nextval('public.permissions_id_seq'::regclass);


--
-- Name: properties id; Type: DEFAULT; Schema: public; Owner: chologic.tech
--

ALTER TABLE ONLY public.properties ALTER COLUMN id SET DEFAULT nextval('public.properties_id_seq'::regclass);


--
-- Name: property_inventory id; Type: DEFAULT; Schema: public; Owner: chologic.tech
--

ALTER TABLE ONLY public.property_inventory ALTER COLUMN id SET DEFAULT nextval('public.property_inventory_id_seq'::regclass);


--
-- Name: release_item_details id; Type: DEFAULT; Schema: public; Owner: chologic.tech
--

ALTER TABLE ONLY public.release_item_details ALTER COLUMN id SET DEFAULT nextval('public.release_item_details_id_seq'::regclass);


--
-- Name: release_items id; Type: DEFAULT; Schema: public; Owner: chologic.tech
--

ALTER TABLE ONLY public.release_items ALTER COLUMN id SET DEFAULT nextval('public.release_items_id_seq'::regclass);


--
-- Name: requisition_items id; Type: DEFAULT; Schema: public; Owner: chologic.tech
--

ALTER TABLE ONLY public.requisition_items ALTER COLUMN id SET DEFAULT nextval('public.requisition_items_id_seq'::regclass);


--
-- Name: requisitions id; Type: DEFAULT; Schema: public; Owner: chologic.tech
--

ALTER TABLE ONLY public.requisitions ALTER COLUMN id SET DEFAULT nextval('public.requisitions_id_seq'::regclass);


--
-- Name: requisitions_status id; Type: DEFAULT; Schema: public; Owner: chologic.tech
--

ALTER TABLE ONLY public.requisitions_status ALTER COLUMN id SET DEFAULT nextval('public.requisitions_status_id_seq'::regclass);


--
-- Name: roles id; Type: DEFAULT; Schema: public; Owner: chologic.tech
--

ALTER TABLE ONLY public.roles ALTER COLUMN id SET DEFAULT nextval('public.roles_id_seq'::regclass);


--
-- Name: sku id; Type: DEFAULT; Schema: public; Owner: chologic.tech
--

ALTER TABLE ONLY public.sku ALTER COLUMN id SET DEFAULT nextval('public.sku_id_seq'::regclass);


--
-- Name: status id; Type: DEFAULT; Schema: public; Owner: chologic.tech
--

ALTER TABLE ONLY public.status ALTER COLUMN id SET DEFAULT nextval('public.status_id_seq'::regclass);


--
-- Name: stock_in_logs id; Type: DEFAULT; Schema: public; Owner: chologic.tech
--

ALTER TABLE ONLY public.stock_in_logs ALTER COLUMN id SET DEFAULT nextval('public.stock_in_logs_id_seq'::regclass);


--
-- Name: suppliers id; Type: DEFAULT; Schema: public; Owner: chologic.tech
--

ALTER TABLE ONLY public.suppliers ALTER COLUMN id SET DEFAULT nextval('public.suppliers_id_seq'::regclass);


--
-- Name: uom id; Type: DEFAULT; Schema: public; Owner: chologic.tech
--

ALTER TABLE ONLY public.uom ALTER COLUMN id SET DEFAULT nextval('public.uom_id_seq'::regclass);


--
-- Name: users id; Type: DEFAULT; Schema: public; Owner: chologic.tech
--

ALTER TABLE ONLY public.users ALTER COLUMN id SET DEFAULT nextval('public.users_id_seq'::regclass);


--
-- Name: asset_units asset_units_pkey; Type: CONSTRAINT; Schema: public; Owner: chologic.tech
--

ALTER TABLE ONLY public.asset_units
    ADD CONSTRAINT asset_units_pkey PRIMARY KEY (id);


--
-- Name: audit_logs audit_logs_pkey; Type: CONSTRAINT; Schema: public; Owner: chologic.tech
--

ALTER TABLE ONLY public.audit_logs
    ADD CONSTRAINT audit_logs_pkey PRIMARY KEY (id);


--
-- Name: brands brands_pkey; Type: CONSTRAINT; Schema: public; Owner: chologic.tech
--

ALTER TABLE ONLY public.brands
    ADD CONSTRAINT brands_pkey PRIMARY KEY (id);


--
-- Name: cache_locks cache_locks_pkey; Type: CONSTRAINT; Schema: public; Owner: chologic.tech
--

ALTER TABLE ONLY public.cache_locks
    ADD CONSTRAINT cache_locks_pkey PRIMARY KEY (key);


--
-- Name: cache cache_pkey; Type: CONSTRAINT; Schema: public; Owner: chologic.tech
--

ALTER TABLE ONLY public.cache
    ADD CONSTRAINT cache_pkey PRIMARY KEY (key);


--
-- Name: categories categories_pkey; Type: CONSTRAINT; Schema: public; Owner: chologic.tech
--

ALTER TABLE ONLY public.categories
    ADD CONSTRAINT categories_pkey PRIMARY KEY (id);


--
-- Name: failed_jobs failed_jobs_pkey; Type: CONSTRAINT; Schema: public; Owner: chologic.tech
--

ALTER TABLE ONLY public.failed_jobs
    ADD CONSTRAINT failed_jobs_pkey PRIMARY KEY (id);


--
-- Name: failed_jobs failed_jobs_uuid_unique; Type: CONSTRAINT; Schema: public; Owner: chologic.tech
--

ALTER TABLE ONLY public.failed_jobs
    ADD CONSTRAINT failed_jobs_uuid_unique UNIQUE (uuid);


--
-- Name: inventory_adjustments inventory_adjustments_pkey; Type: CONSTRAINT; Schema: public; Owner: chologic.tech
--

ALTER TABLE ONLY public.inventory_adjustments
    ADD CONSTRAINT inventory_adjustments_pkey PRIMARY KEY (id);


--
-- Name: inventory_transfers inventory_transfers_pkey; Type: CONSTRAINT; Schema: public; Owner: chologic.tech
--

ALTER TABLE ONLY public.inventory_transfers
    ADD CONSTRAINT inventory_transfers_pkey PRIMARY KEY (id);


--
-- Name: inventory_transfers inventory_transfers_transfer_number_key; Type: CONSTRAINT; Schema: public; Owner: chologic.tech
--

ALTER TABLE ONLY public.inventory_transfers
    ADD CONSTRAINT inventory_transfers_transfer_number_key UNIQUE (transfer_number);


--
-- Name: item_deployment_items item_deployment_items_pkey; Type: CONSTRAINT; Schema: public; Owner: chologic.tech
--

ALTER TABLE ONLY public.item_deployment_items
    ADD CONSTRAINT item_deployment_items_pkey PRIMARY KEY (id);


--
-- Name: item_deployments item_deployments_pkey; Type: CONSTRAINT; Schema: public; Owner: chologic.tech
--

ALTER TABLE ONLY public.item_deployments
    ADD CONSTRAINT item_deployments_pkey PRIMARY KEY (id);


--
-- Name: item_deployments item_deployments_reference_no_unique; Type: CONSTRAINT; Schema: public; Owner: chologic.tech
--

ALTER TABLE ONLY public.item_deployments
    ADD CONSTRAINT item_deployments_reference_no_unique UNIQUE (reference_no);


--
-- Name: item_masterlist item_masterlist_pkey; Type: CONSTRAINT; Schema: public; Owner: chologic.tech
--

ALTER TABLE ONLY public.item_masterlist
    ADD CONSTRAINT item_masterlist_pkey PRIMARY KEY (id);


--
-- Name: job_batches job_batches_pkey; Type: CONSTRAINT; Schema: public; Owner: chologic.tech
--

ALTER TABLE ONLY public.job_batches
    ADD CONSTRAINT job_batches_pkey PRIMARY KEY (id);


--
-- Name: jobs jobs_pkey; Type: CONSTRAINT; Schema: public; Owner: chologic.tech
--

ALTER TABLE ONLY public.jobs
    ADD CONSTRAINT jobs_pkey PRIMARY KEY (id);


--
-- Name: locations locations_pkey; Type: CONSTRAINT; Schema: public; Owner: chologic.tech
--

ALTER TABLE ONLY public.locations
    ADD CONSTRAINT locations_pkey PRIMARY KEY (id);


--
-- Name: main_inventory main_inventory_item_id_ukey; Type: CONSTRAINT; Schema: public; Owner: chologic.tech
--

ALTER TABLE ONLY public.main_inventory
    ADD CONSTRAINT main_inventory_item_id_ukey UNIQUE (item_id);


--
-- Name: main_inventory main_inventory_pkey; Type: CONSTRAINT; Schema: public; Owner: chologic.tech
--

ALTER TABLE ONLY public.main_inventory
    ADD CONSTRAINT main_inventory_pkey PRIMARY KEY (id);


--
-- Name: migrations migrations_pkey; Type: CONSTRAINT; Schema: public; Owner: chologic.tech
--

ALTER TABLE ONLY public.migrations
    ADD CONSTRAINT migrations_pkey PRIMARY KEY (id);


--
-- Name: model_has_permissions model_has_permissions_pkey; Type: CONSTRAINT; Schema: public; Owner: chologic.tech
--

ALTER TABLE ONLY public.model_has_permissions
    ADD CONSTRAINT model_has_permissions_pkey PRIMARY KEY (permission_id, model_id, model_type);


--
-- Name: model_has_roles model_has_roles_pkey; Type: CONSTRAINT; Schema: public; Owner: chologic.tech
--

ALTER TABLE ONLY public.model_has_roles
    ADD CONSTRAINT model_has_roles_pkey PRIMARY KEY (role_id, model_id, model_type);


--
-- Name: models models_pkey; Type: CONSTRAINT; Schema: public; Owner: chologic.tech
--

ALTER TABLE ONLY public.models
    ADD CONSTRAINT models_pkey PRIMARY KEY (id);


--
-- Name: permissions permissions_name_guard_name_unique; Type: CONSTRAINT; Schema: public; Owner: chologic.tech
--

ALTER TABLE ONLY public.permissions
    ADD CONSTRAINT permissions_name_guard_name_unique UNIQUE (name, guard_name);


--
-- Name: permissions permissions_pkey; Type: CONSTRAINT; Schema: public; Owner: chologic.tech
--

ALTER TABLE ONLY public.permissions
    ADD CONSTRAINT permissions_pkey PRIMARY KEY (id);


--
-- Name: properties properties_pkey; Type: CONSTRAINT; Schema: public; Owner: chologic.tech
--

ALTER TABLE ONLY public.properties
    ADD CONSTRAINT properties_pkey PRIMARY KEY (id);


--
-- Name: property_inventory property_inventory_pkey; Type: CONSTRAINT; Schema: public; Owner: chologic.tech
--

ALTER TABLE ONLY public.property_inventory
    ADD CONSTRAINT property_inventory_pkey PRIMARY KEY (id);


--
-- Name: property_inventory property_inventory_property_item_ukey; Type: CONSTRAINT; Schema: public; Owner: chologic.tech
--

ALTER TABLE ONLY public.property_inventory
    ADD CONSTRAINT property_inventory_property_item_ukey UNIQUE (property_id, item_id);


--
-- Name: release_item_details release_item_details_pkey; Type: CONSTRAINT; Schema: public; Owner: chologic.tech
--

ALTER TABLE ONLY public.release_item_details
    ADD CONSTRAINT release_item_details_pkey PRIMARY KEY (id);


--
-- Name: release_items release_items_pkey; Type: CONSTRAINT; Schema: public; Owner: chologic.tech
--

ALTER TABLE ONLY public.release_items
    ADD CONSTRAINT release_items_pkey PRIMARY KEY (id);


--
-- Name: requisition_items requisition_items_pkey; Type: CONSTRAINT; Schema: public; Owner: chologic.tech
--

ALTER TABLE ONLY public.requisition_items
    ADD CONSTRAINT requisition_items_pkey PRIMARY KEY (id);


--
-- Name: requisitions requisitions_pkey; Type: CONSTRAINT; Schema: public; Owner: chologic.tech
--

ALTER TABLE ONLY public.requisitions
    ADD CONSTRAINT requisitions_pkey PRIMARY KEY (id);


--
-- Name: requisitions_status requisitions_status_pkey; Type: CONSTRAINT; Schema: public; Owner: chologic.tech
--

ALTER TABLE ONLY public.requisitions_status
    ADD CONSTRAINT requisitions_status_pkey PRIMARY KEY (id);


--
-- Name: role_has_permissions role_has_permissions_pkey; Type: CONSTRAINT; Schema: public; Owner: chologic.tech
--

ALTER TABLE ONLY public.role_has_permissions
    ADD CONSTRAINT role_has_permissions_pkey PRIMARY KEY (permission_id, role_id);


--
-- Name: roles role_pkey; Type: CONSTRAINT; Schema: public; Owner: chologic.tech
--

ALTER TABLE ONLY public.roles
    ADD CONSTRAINT role_pkey PRIMARY KEY (id);


--
-- Name: roles roles_ukey_name; Type: CONSTRAINT; Schema: public; Owner: chologic.tech
--

ALTER TABLE ONLY public.roles
    ADD CONSTRAINT roles_ukey_name UNIQUE (name);


--
-- Name: asset_units serial_ukey; Type: CONSTRAINT; Schema: public; Owner: chologic.tech
--

ALTER TABLE ONLY public.asset_units
    ADD CONSTRAINT serial_ukey UNIQUE (serial_number);


--
-- Name: sessions sessions_pkey; Type: CONSTRAINT; Schema: public; Owner: chologic.tech
--

ALTER TABLE ONLY public.sessions
    ADD CONSTRAINT sessions_pkey PRIMARY KEY (id);


--
-- Name: sku sku_pkey; Type: CONSTRAINT; Schema: public; Owner: chologic.tech
--

ALTER TABLE ONLY public.sku
    ADD CONSTRAINT sku_pkey PRIMARY KEY (id);


--
-- Name: sku sku_sku_code_unique; Type: CONSTRAINT; Schema: public; Owner: chologic.tech
--

ALTER TABLE ONLY public.sku
    ADD CONSTRAINT sku_sku_code_unique UNIQUE (sku_code);


--
-- Name: status status_pkey; Type: CONSTRAINT; Schema: public; Owner: chologic.tech
--

ALTER TABLE ONLY public.status
    ADD CONSTRAINT status_pkey PRIMARY KEY (id);


--
-- Name: stock_in_logs stock_in_logs_pkey; Type: CONSTRAINT; Schema: public; Owner: chologic.tech
--

ALTER TABLE ONLY public.stock_in_logs
    ADD CONSTRAINT stock_in_logs_pkey PRIMARY KEY (id);


--
-- Name: suppliers suppliers_pkey; Type: CONSTRAINT; Schema: public; Owner: chologic.tech
--

ALTER TABLE ONLY public.suppliers
    ADD CONSTRAINT suppliers_pkey PRIMARY KEY (id);


--
-- Name: uom uom_name_unique; Type: CONSTRAINT; Schema: public; Owner: chologic.tech
--

ALTER TABLE ONLY public.uom
    ADD CONSTRAINT uom_name_unique UNIQUE (name);


--
-- Name: uom uom_pkey; Type: CONSTRAINT; Schema: public; Owner: chologic.tech
--

ALTER TABLE ONLY public.uom
    ADD CONSTRAINT uom_pkey PRIMARY KEY (id);


--
-- Name: users users_pkey; Type: CONSTRAINT; Schema: public; Owner: chologic.tech
--

ALTER TABLE ONLY public.users
    ADD CONSTRAINT users_pkey PRIMARY KEY (id);


--
-- Name: asset_units_serial_lower_unique; Type: INDEX; Schema: public; Owner: chologic.tech
--

CREATE UNIQUE INDEX asset_units_serial_lower_unique ON public.asset_units USING btree (lower(TRIM(BOTH FROM serial_number)));


--
-- Name: cache_expiration_index; Type: INDEX; Schema: public; Owner: chologic.tech
--

CREATE INDEX cache_expiration_index ON public.cache USING btree (expiration);


--
-- Name: cache_locks_expiration_index; Type: INDEX; Schema: public; Owner: chologic.tech
--

CREATE INDEX cache_locks_expiration_index ON public.cache_locks USING btree (expiration);


--
-- Name: failed_jobs_connection_queue_failed_at_index; Type: INDEX; Schema: public; Owner: chologic.tech
--

CREATE INDEX failed_jobs_connection_queue_failed_at_index ON public.failed_jobs USING btree (connection, queue, failed_at);


--
-- Name: idx_adjustments_created_at; Type: INDEX; Schema: public; Owner: chologic.tech
--

CREATE INDEX idx_adjustments_created_at ON public.inventory_adjustments USING btree (created_at);


--
-- Name: idx_adjustments_item_id; Type: INDEX; Schema: public; Owner: chologic.tech
--

CREATE INDEX idx_adjustments_item_id ON public.inventory_adjustments USING btree (item_id);


--
-- Name: idx_asset_units_item; Type: INDEX; Schema: public; Owner: chologic.tech
--

CREATE INDEX idx_asset_units_item ON public.asset_units USING btree (item_id);


--
-- Name: idx_asset_units_property; Type: INDEX; Schema: public; Owner: chologic.tech
--

CREATE INDEX idx_asset_units_property ON public.asset_units USING btree (property_id);


--
-- Name: idx_asset_units_status; Type: INDEX; Schema: public; Owner: chologic.tech
--

CREATE INDEX idx_asset_units_status ON public.asset_units USING btree (status);


--
-- Name: idx_asset_units_stock_in_log; Type: INDEX; Schema: public; Owner: chologic.tech
--

CREATE INDEX idx_asset_units_stock_in_log ON public.asset_units USING btree (stock_in_log_id);


--
-- Name: idx_audit_logs_table_record; Type: INDEX; Schema: public; Owner: chologic.tech
--

CREATE INDEX idx_audit_logs_table_record ON public.audit_logs USING btree (table_name, record_id);


--
-- Name: idx_audit_logs_user; Type: INDEX; Schema: public; Owner: chologic.tech
--

CREATE INDEX idx_audit_logs_user ON public.audit_logs USING btree (user_id);


--
-- Name: idx_item_masterlist_category; Type: INDEX; Schema: public; Owner: chologic.tech
--

CREATE INDEX idx_item_masterlist_category ON public.item_masterlist USING btree (category_id);


--
-- Name: idx_item_masterlist_sku_id; Type: INDEX; Schema: public; Owner: chologic.tech
--

CREATE INDEX idx_item_masterlist_sku_id ON public.item_masterlist USING btree (sku_id);


--
-- Name: idx_item_masterlist_uom_id; Type: INDEX; Schema: public; Owner: chologic.tech
--

CREATE INDEX idx_item_masterlist_uom_id ON public.item_masterlist USING btree (uom_id);


--
-- Name: idx_locations_property_id; Type: INDEX; Schema: public; Owner: chologic.tech
--

CREATE INDEX idx_locations_property_id ON public.locations USING btree (property_id);


--
-- Name: idx_main_inventory_item; Type: INDEX; Schema: public; Owner: chologic.tech
--

CREATE INDEX idx_main_inventory_item ON public.main_inventory USING btree (item_id);


--
-- Name: idx_models_brand_id; Type: INDEX; Schema: public; Owner: chologic.tech
--

CREATE INDEX idx_models_brand_id ON public.models USING btree (brand_id);


--
-- Name: idx_property_inventory_prop_item; Type: INDEX; Schema: public; Owner: chologic.tech
--

CREATE INDEX idx_property_inventory_prop_item ON public.property_inventory USING btree (property_id, item_id);


--
-- Name: idx_release_details_asset; Type: INDEX; Schema: public; Owner: chologic.tech
--

CREATE INDEX idx_release_details_asset ON public.release_item_details USING btree (asset_unit_id);


--
-- Name: idx_release_details_release; Type: INDEX; Schema: public; Owner: chologic.tech
--

CREATE INDEX idx_release_details_release ON public.release_item_details USING btree (release_id);


--
-- Name: idx_release_items_req; Type: INDEX; Schema: public; Owner: chologic.tech
--

CREATE INDEX idx_release_items_req ON public.release_items USING btree (requisition_id);


--
-- Name: idx_req_items_item; Type: INDEX; Schema: public; Owner: chologic.tech
--

CREATE INDEX idx_req_items_item ON public.requisition_items USING btree (item_id);


--
-- Name: idx_req_items_requisition; Type: INDEX; Schema: public; Owner: chologic.tech
--

CREATE INDEX idx_req_items_requisition ON public.requisition_items USING btree (requisition_id);


--
-- Name: idx_requisitions_property; Type: INDEX; Schema: public; Owner: chologic.tech
--

CREATE INDEX idx_requisitions_property ON public.requisitions USING btree (property_id);


--
-- Name: idx_requisitions_status; Type: INDEX; Schema: public; Owner: chologic.tech
--

CREATE INDEX idx_requisitions_status ON public.requisitions USING btree (status);


--
-- Name: idx_stock_in_item_id; Type: INDEX; Schema: public; Owner: chologic.tech
--

CREATE INDEX idx_stock_in_item_id ON public.stock_in_logs USING btree (item_id);


--
-- Name: idx_stock_in_property; Type: INDEX; Schema: public; Owner: chologic.tech
--

CREATE INDEX idx_stock_in_property ON public.stock_in_logs USING btree (property_id);


--
-- Name: idx_stock_in_received_date; Type: INDEX; Schema: public; Owner: chologic.tech
--

CREATE INDEX idx_stock_in_received_date ON public.stock_in_logs USING btree (received_date);


--
-- Name: idx_transfers_from_to; Type: INDEX; Schema: public; Owner: chologic.tech
--

CREATE INDEX idx_transfers_from_to ON public.inventory_transfers USING btree (from_property_id, to_property_id);


--
-- Name: idx_transfers_item_id; Type: INDEX; Schema: public; Owner: chologic.tech
--

CREATE INDEX idx_transfers_item_id ON public.inventory_transfers USING btree (item_id);


--
-- Name: item_deployment_items_asset_unit_id_index; Type: INDEX; Schema: public; Owner: chologic.tech
--

CREATE INDEX item_deployment_items_asset_unit_id_index ON public.item_deployment_items USING btree (asset_unit_id);


--
-- Name: item_deployment_items_deployment_id_index; Type: INDEX; Schema: public; Owner: chologic.tech
--

CREATE INDEX item_deployment_items_deployment_id_index ON public.item_deployment_items USING btree (deployment_id);


--
-- Name: item_deployment_items_item_id_index; Type: INDEX; Schema: public; Owner: chologic.tech
--

CREATE INDEX item_deployment_items_item_id_index ON public.item_deployment_items USING btree (item_id);


--
-- Name: item_deployments_created_at_index; Type: INDEX; Schema: public; Owner: chologic.tech
--

CREATE INDEX item_deployments_created_at_index ON public.item_deployments USING btree (created_at);


--
-- Name: item_deployments_location_id_index; Type: INDEX; Schema: public; Owner: chologic.tech
--

CREATE INDEX item_deployments_location_id_index ON public.item_deployments USING btree (location_id);


--
-- Name: item_deployments_property_id_index; Type: INDEX; Schema: public; Owner: chologic.tech
--

CREATE INDEX item_deployments_property_id_index ON public.item_deployments USING btree (property_id);


--
-- Name: item_deployments_status_index; Type: INDEX; Schema: public; Owner: chologic.tech
--

CREATE INDEX item_deployments_status_index ON public.item_deployments USING btree (status);


--
-- Name: jobs_queue_index; Type: INDEX; Schema: public; Owner: chologic.tech
--

CREATE INDEX jobs_queue_index ON public.jobs USING btree (queue);


--
-- Name: model_has_permissions_model_id_model_type_index; Type: INDEX; Schema: public; Owner: chologic.tech
--

CREATE INDEX model_has_permissions_model_id_model_type_index ON public.model_has_permissions USING btree (model_id, model_type);


--
-- Name: model_has_roles_model_id_model_type_index; Type: INDEX; Schema: public; Owner: chologic.tech
--

CREATE INDEX model_has_roles_model_id_model_type_index ON public.model_has_roles USING btree (model_id, model_type);


--
-- Name: sessions_last_activity_index; Type: INDEX; Schema: public; Owner: chologic.tech
--

CREATE INDEX sessions_last_activity_index ON public.sessions USING btree (last_activity);


--
-- Name: sessions_user_id_index; Type: INDEX; Schema: public; Owner: chologic.tech
--

CREATE INDEX sessions_user_id_index ON public.sessions USING btree (user_id);


--
-- Name: suppliers_name_lower_unique; Type: INDEX; Schema: public; Owner: chologic.tech
--

CREATE UNIQUE INDEX suppliers_name_lower_unique ON public.suppliers USING btree (lower(TRIM(BOTH FROM name)));


--
-- Name: uq_uom_code; Type: INDEX; Schema: public; Owner: chologic.tech
--

CREATE UNIQUE INDEX uq_uom_code ON public.uom USING btree (lower((code)::text));


--
-- Name: inventory_transfers trg_auto_inventory_transfer; Type: TRIGGER; Schema: public; Owner: chologic.tech
--

CREATE TRIGGER trg_auto_inventory_transfer AFTER INSERT ON public.inventory_transfers FOR EACH ROW WHEN (((new.status)::text = 'Completed'::text)) EXECUTE FUNCTION public.fn_process_inventory_transfer();


--
-- Name: release_item_details trg_auto_release_fulfillment; Type: TRIGGER; Schema: public; Owner: chologic.tech
--

CREATE TRIGGER trg_auto_release_fulfillment AFTER INSERT ON public.release_item_details FOR EACH ROW EXECUTE FUNCTION public.fn_process_release_fulfillment();


--
-- Name: stock_in_logs trg_auto_stock_in; Type: TRIGGER; Schema: public; Owner: chologic.tech
--

CREATE TRIGGER trg_auto_stock_in AFTER INSERT ON public.stock_in_logs FOR EACH ROW EXECUTE FUNCTION public.fn_process_stock_in();


--
-- Name: item_masterlist trg_item_masterlist_updated_at; Type: TRIGGER; Schema: public; Owner: chologic.tech
--

CREATE TRIGGER trg_item_masterlist_updated_at BEFORE UPDATE ON public.item_masterlist FOR EACH ROW EXECUTE FUNCTION public.fn_update_timestamp();


--
-- Name: asset_units asset_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: chologic.tech
--

ALTER TABLE ONLY public.asset_units
    ADD CONSTRAINT asset_id_fkey FOREIGN KEY (item_id) REFERENCES public.item_masterlist(id);


--
-- Name: asset_units asset_units_location_fkey; Type: FK CONSTRAINT; Schema: public; Owner: chologic.tech
--

ALTER TABLE ONLY public.asset_units
    ADD CONSTRAINT asset_units_location_fkey FOREIGN KEY (location_id) REFERENCES public.locations(id) ON DELETE SET NULL;


--
-- Name: asset_units asset_units_property_fkey; Type: FK CONSTRAINT; Schema: public; Owner: chologic.tech
--

ALTER TABLE ONLY public.asset_units
    ADD CONSTRAINT asset_units_property_fkey FOREIGN KEY (property_id) REFERENCES public.properties(id) ON DELETE SET NULL;


--
-- Name: asset_units asset_units_stock_in_log_fkey; Type: FK CONSTRAINT; Schema: public; Owner: chologic.tech
--

ALTER TABLE ONLY public.asset_units
    ADD CONSTRAINT asset_units_stock_in_log_fkey FOREIGN KEY (stock_in_log_id) REFERENCES public.stock_in_logs(id) ON DELETE SET NULL;


--
-- Name: asset_units asset_units_supplier_fkey; Type: FK CONSTRAINT; Schema: public; Owner: chologic.tech
--

ALTER TABLE ONLY public.asset_units
    ADD CONSTRAINT asset_units_supplier_fkey FOREIGN KEY (supplier_id) REFERENCES public.suppliers(id);


--
-- Name: inventory_adjustments inventory_adjustments_adjusted_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: chologic.tech
--

ALTER TABLE ONLY public.inventory_adjustments
    ADD CONSTRAINT inventory_adjustments_adjusted_by_fkey FOREIGN KEY (adjusted_by) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: inventory_adjustments inventory_adjustments_item_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: chologic.tech
--

ALTER TABLE ONLY public.inventory_adjustments
    ADD CONSTRAINT inventory_adjustments_item_id_fkey FOREIGN KEY (item_id) REFERENCES public.item_masterlist(id) ON DELETE RESTRICT;


--
-- Name: inventory_adjustments inventory_adjustments_property_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: chologic.tech
--

ALTER TABLE ONLY public.inventory_adjustments
    ADD CONSTRAINT inventory_adjustments_property_id_fkey FOREIGN KEY (property_id) REFERENCES public.properties(id) ON DELETE RESTRICT;


--
-- Name: inventory_transfers inventory_transfers_from_property_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: chologic.tech
--

ALTER TABLE ONLY public.inventory_transfers
    ADD CONSTRAINT inventory_transfers_from_property_id_fkey FOREIGN KEY (from_property_id) REFERENCES public.properties(id) ON DELETE RESTRICT;


--
-- Name: inventory_transfers inventory_transfers_item_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: chologic.tech
--

ALTER TABLE ONLY public.inventory_transfers
    ADD CONSTRAINT inventory_transfers_item_id_fkey FOREIGN KEY (item_id) REFERENCES public.item_masterlist(id) ON DELETE RESTRICT;


--
-- Name: inventory_transfers inventory_transfers_to_property_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: chologic.tech
--

ALTER TABLE ONLY public.inventory_transfers
    ADD CONSTRAINT inventory_transfers_to_property_id_fkey FOREIGN KEY (to_property_id) REFERENCES public.properties(id) ON DELETE RESTRICT;


--
-- Name: inventory_transfers inventory_transfers_transferred_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: chologic.tech
--

ALTER TABLE ONLY public.inventory_transfers
    ADD CONSTRAINT inventory_transfers_transferred_by_fkey FOREIGN KEY (transferred_by) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: item_deployment_items item_deployment_items_asset_unit_id_foreign; Type: FK CONSTRAINT; Schema: public; Owner: chologic.tech
--

ALTER TABLE ONLY public.item_deployment_items
    ADD CONSTRAINT item_deployment_items_asset_unit_id_foreign FOREIGN KEY (asset_unit_id) REFERENCES public.asset_units(id) ON DELETE SET NULL;


--
-- Name: item_deployment_items item_deployment_items_deployment_id_foreign; Type: FK CONSTRAINT; Schema: public; Owner: chologic.tech
--

ALTER TABLE ONLY public.item_deployment_items
    ADD CONSTRAINT item_deployment_items_deployment_id_foreign FOREIGN KEY (deployment_id) REFERENCES public.item_deployments(id) ON DELETE CASCADE;


--
-- Name: item_deployment_items item_deployment_items_item_id_foreign; Type: FK CONSTRAINT; Schema: public; Owner: chologic.tech
--

ALTER TABLE ONLY public.item_deployment_items
    ADD CONSTRAINT item_deployment_items_item_id_foreign FOREIGN KEY (item_id) REFERENCES public.item_masterlist(id) ON DELETE RESTRICT;


--
-- Name: item_deployments item_deployments_deployed_by_foreign; Type: FK CONSTRAINT; Schema: public; Owner: chologic.tech
--

ALTER TABLE ONLY public.item_deployments
    ADD CONSTRAINT item_deployments_deployed_by_foreign FOREIGN KEY (deployed_by) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: item_deployments item_deployments_location_id_foreign; Type: FK CONSTRAINT; Schema: public; Owner: chologic.tech
--

ALTER TABLE ONLY public.item_deployments
    ADD CONSTRAINT item_deployments_location_id_foreign FOREIGN KEY (location_id) REFERENCES public.locations(id) ON DELETE RESTRICT;


--
-- Name: item_deployments item_deployments_property_id_foreign; Type: FK CONSTRAINT; Schema: public; Owner: chologic.tech
--

ALTER TABLE ONLY public.item_deployments
    ADD CONSTRAINT item_deployments_property_id_foreign FOREIGN KEY (property_id) REFERENCES public.properties(id) ON DELETE SET NULL;


--
-- Name: item_masterlist item_masterlist_sku_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: chologic.tech
--

ALTER TABLE ONLY public.item_masterlist
    ADD CONSTRAINT item_masterlist_sku_id_fkey FOREIGN KEY (sku_id) REFERENCES public.sku(id) ON DELETE SET NULL;


--
-- Name: item_masterlist item_masterlist_uom_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: chologic.tech
--

ALTER TABLE ONLY public.item_masterlist
    ADD CONSTRAINT item_masterlist_uom_id_fkey FOREIGN KEY (uom_id) REFERENCES public.uom(id) ON DELETE SET NULL;


--
-- Name: item_masterlist items_brand_fkey; Type: FK CONSTRAINT; Schema: public; Owner: chologic.tech
--

ALTER TABLE ONLY public.item_masterlist
    ADD CONSTRAINT items_brand_fkey FOREIGN KEY (brand_id) REFERENCES public.brands(id);


--
-- Name: item_masterlist items_category_fkey; Type: FK CONSTRAINT; Schema: public; Owner: chologic.tech
--

ALTER TABLE ONLY public.item_masterlist
    ADD CONSTRAINT items_category_fkey FOREIGN KEY (category_id) REFERENCES public.categories(id);


--
-- Name: item_masterlist items_model_fkey; Type: FK CONSTRAINT; Schema: public; Owner: chologic.tech
--

ALTER TABLE ONLY public.item_masterlist
    ADD CONSTRAINT items_model_fkey FOREIGN KEY (model_id) REFERENCES public.models(id);


--
-- Name: locations locations_property_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: chologic.tech
--

ALTER TABLE ONLY public.locations
    ADD CONSTRAINT locations_property_id_fkey FOREIGN KEY (property_id) REFERENCES public.properties(id) ON DELETE CASCADE;


--
-- Name: main_inventory minventory_fkey; Type: FK CONSTRAINT; Schema: public; Owner: chologic.tech
--

ALTER TABLE ONLY public.main_inventory
    ADD CONSTRAINT minventory_fkey FOREIGN KEY (item_id) REFERENCES public.item_masterlist(id);


--
-- Name: model_has_permissions model_has_permissions_permission_id_foreign; Type: FK CONSTRAINT; Schema: public; Owner: chologic.tech
--

ALTER TABLE ONLY public.model_has_permissions
    ADD CONSTRAINT model_has_permissions_permission_id_foreign FOREIGN KEY (permission_id) REFERENCES public.permissions(id) ON DELETE CASCADE;


--
-- Name: model_has_roles model_has_roles_role_id_foreign; Type: FK CONSTRAINT; Schema: public; Owner: chologic.tech
--

ALTER TABLE ONLY public.model_has_roles
    ADD CONSTRAINT model_has_roles_role_id_foreign FOREIGN KEY (role_id) REFERENCES public.roles(id) ON DELETE CASCADE;


--
-- Name: models models_brand_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: chologic.tech
--

ALTER TABLE ONLY public.models
    ADD CONSTRAINT models_brand_id_fkey FOREIGN KEY (brand_id) REFERENCES public.brands(id) ON DELETE CASCADE;


--
-- Name: property_inventory property_inventory_item_fkey; Type: FK CONSTRAINT; Schema: public; Owner: chologic.tech
--

ALTER TABLE ONLY public.property_inventory
    ADD CONSTRAINT property_inventory_item_fkey FOREIGN KEY (item_id) REFERENCES public.item_masterlist(id) ON DELETE RESTRICT;


--
-- Name: property_inventory property_inventory_property_fkey; Type: FK CONSTRAINT; Schema: public; Owner: chologic.tech
--

ALTER TABLE ONLY public.property_inventory
    ADD CONSTRAINT property_inventory_property_fkey FOREIGN KEY (property_id) REFERENCES public.properties(id) ON DELETE CASCADE;


--
-- Name: release_items release_items_requisition_fkey; Type: FK CONSTRAINT; Schema: public; Owner: chologic.tech
--

ALTER TABLE ONLY public.release_items
    ADD CONSTRAINT release_items_requisition_fkey FOREIGN KEY (requisition_id) REFERENCES public.requisitions(id);


--
-- Name: requisition_items req_items_item_fkey; Type: FK CONSTRAINT; Schema: public; Owner: chologic.tech
--

ALTER TABLE ONLY public.requisition_items
    ADD CONSTRAINT req_items_item_fkey FOREIGN KEY (item_id) REFERENCES public.item_masterlist(id);


--
-- Name: requisition_items req_items_requisition_fkey; Type: FK CONSTRAINT; Schema: public; Owner: chologic.tech
--

ALTER TABLE ONLY public.requisition_items
    ADD CONSTRAINT req_items_requisition_fkey FOREIGN KEY (requisition_id) REFERENCES public.requisitions(id);


--
-- Name: release_item_details rf_assetunitid_fkey; Type: FK CONSTRAINT; Schema: public; Owner: chologic.tech
--

ALTER TABLE ONLY public.release_item_details
    ADD CONSTRAINT rf_assetunitid_fkey FOREIGN KEY (asset_unit_id) REFERENCES public.asset_units(id) ON DELETE SET NULL;


--
-- Name: release_item_details rf_itemid_fkey; Type: FK CONSTRAINT; Schema: public; Owner: chologic.tech
--

ALTER TABLE ONLY public.release_item_details
    ADD CONSTRAINT rf_itemid_fkey FOREIGN KEY (item_id) REFERENCES public.item_masterlist(id);


--
-- Name: requisitions rf_property_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: chologic.tech
--

ALTER TABLE ONLY public.requisitions
    ADD CONSTRAINT rf_property_id_fkey FOREIGN KEY (property_id) REFERENCES public.properties(id);


--
-- Name: release_items rf_releasedby_fkey; Type: FK CONSTRAINT; Schema: public; Owner: chologic.tech
--

ALTER TABLE ONLY public.release_items
    ADD CONSTRAINT rf_releasedby_fkey FOREIGN KEY (released_by) REFERENCES public.users(id);


--
-- Name: release_item_details rf_releaseid_fkey; Type: FK CONSTRAINT; Schema: public; Owner: chologic.tech
--

ALTER TABLE ONLY public.release_item_details
    ADD CONSTRAINT rf_releaseid_fkey FOREIGN KEY (release_id) REFERENCES public.release_items(id);


--
-- Name: requisitions rf_statusid_fkey; Type: FK CONSTRAINT; Schema: public; Owner: chologic.tech
--

ALTER TABLE ONLY public.requisitions
    ADD CONSTRAINT rf_statusid_fkey FOREIGN KEY (status) REFERENCES public.requisitions_status(id);


--
-- Name: requisitions rf_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: chologic.tech
--

ALTER TABLE ONLY public.requisitions
    ADD CONSTRAINT rf_user_id_fkey FOREIGN KEY (requested_by) REFERENCES public.users(id);


--
-- Name: role_has_permissions role_has_permissions_permission_id_foreign; Type: FK CONSTRAINT; Schema: public; Owner: chologic.tech
--

ALTER TABLE ONLY public.role_has_permissions
    ADD CONSTRAINT role_has_permissions_permission_id_foreign FOREIGN KEY (permission_id) REFERENCES public.permissions(id) ON DELETE CASCADE;


--
-- Name: role_has_permissions role_has_permissions_role_id_foreign; Type: FK CONSTRAINT; Schema: public; Owner: chologic.tech
--

ALTER TABLE ONLY public.role_has_permissions
    ADD CONSTRAINT role_has_permissions_role_id_foreign FOREIGN KEY (role_id) REFERENCES public.roles(id) ON DELETE CASCADE;


--
-- Name: stock_in_logs stock_in_logs_item_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: chologic.tech
--

ALTER TABLE ONLY public.stock_in_logs
    ADD CONSTRAINT stock_in_logs_item_id_fkey FOREIGN KEY (item_id) REFERENCES public.item_masterlist(id) ON DELETE RESTRICT;


--
-- Name: stock_in_logs stock_in_logs_property_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: chologic.tech
--

ALTER TABLE ONLY public.stock_in_logs
    ADD CONSTRAINT stock_in_logs_property_id_fkey FOREIGN KEY (property_id) REFERENCES public.properties(id) ON DELETE SET NULL;


--
-- Name: stock_in_logs stock_in_logs_received_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: chologic.tech
--

ALTER TABLE ONLY public.stock_in_logs
    ADD CONSTRAINT stock_in_logs_received_by_fkey FOREIGN KEY (received_by) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: stock_in_logs stock_in_logs_supplier_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: chologic.tech
--

ALTER TABLE ONLY public.stock_in_logs
    ADD CONSTRAINT stock_in_logs_supplier_id_fkey FOREIGN KEY (supplier_id) REFERENCES public.suppliers(id) ON DELETE SET NULL;


--
-- Name: audit_logs user_history_fkey; Type: FK CONSTRAINT; Schema: public; Owner: chologic.tech
--

ALTER TABLE ONLY public.audit_logs
    ADD CONSTRAINT user_history_fkey FOREIGN KEY (user_id) REFERENCES public.users(id);


--
-- Name: users user_property_fkey; Type: FK CONSTRAINT; Schema: public; Owner: chologic.tech
--

ALTER TABLE ONLY public.users
    ADD CONSTRAINT user_property_fkey FOREIGN KEY (property_id) REFERENCES public.properties(id);


--
-- Name: users user_role_fkey; Type: FK CONSTRAINT; Schema: public; Owner: chologic.tech
--

ALTER TABLE ONLY public.users
    ADD CONSTRAINT user_role_fkey FOREIGN KEY (role_id) REFERENCES public.roles(id);


--
-- PostgreSQL database dump complete
--

\unrestrict 7Y5LNgsq5KRkKUQbg2esQesvkggfIo3vUc4R2woZQ8oA7gkaidasBCVhdmCzMGI

