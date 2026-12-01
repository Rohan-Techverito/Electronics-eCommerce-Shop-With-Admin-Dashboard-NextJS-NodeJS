"use client";
import { AdminOrders, DashboardSidebar } from "@/components";
import React, { Suspense } from "react";

const AdminOrdersFallback = () => (
  <div className="xl:ml-5 w-full max-xl:mt-5">
    <h1 className="text-3xl font-semibold text-center mb-5">All orders</h1>
    <div className="flex items-center justify-center h-64">
      <span className="loading loading-spinner loading-lg"></span>
    </div>
  </div>
);

const DashboardOrdersPage = () => {
  return (
    <div className="bg-white flex justify-start max-w-screen-2xl mx-auto h-full max-xl:flex-col max-xl:h-fit">
      <DashboardSidebar />
      <Suspense fallback={<AdminOrdersFallback />}>
        <AdminOrders />
      </Suspense>
    </div>
  );
};

export default DashboardOrdersPage;
