import React, { useState, useEffect } from 'react';
import { 
  Users as UsersIcon, Search, UserPlus, Shield, 
  Building2, Edit3, AlertTriangle, Trash2, CheckCircle2, XCircle,
  ChevronLeft, ChevronRight
} from 'lucide-react';
import AuthenticatedLayout from '@/Layouts/AuthenticatedLayout';
import { Head, router } from '@inertiajs/react';
import { UserModal } from '@/Components/Modals/UserModal';
import { toast } from 'sonner';
import Can from '@/Components/Can'; // Import the 'can' component for permission checks

const PAGE_SIZE = 10;

const getRoleBadgeStyle = (roleName) => {
  const normalized = String(roleName || 'Staff').trim().toLowerCase();

  if (normalized === 'super admin' || normalized === 'superadmin') {
    return {
      badge: 'bg-emerald-50 text-emerald-700 border-emerald-200',
      icon: 'text-emerald-600',
    };
  }

  if (normalized.includes('admin')) {
    return {
      badge: 'bg-purple-50 text-purple-700 border-purple-200',
      icon: 'text-purple-500',
    };
  }

  if (normalized.includes('manager')) {
    return {
      badge: 'bg-amber-50 text-amber-700 border-amber-200',
      icon: 'text-amber-500',
    };
  }

  if (normalized.includes('supervisor') || normalized.includes('staff')) {
    return {
      badge: 'bg-sky-50 text-sky-700 border-sky-200',
      icon: 'text-sky-500',
    };
  }

  return {
    badge: 'bg-slate-100 text-slate-700 border-slate-200',
    icon: 'text-slate-500',
  };
};

export default function Users({ users = [], roles = [], properties = [], statuses = [] }) {
  // console.log("RAW USERS PROP:", users);
  // console.log("RAW ROLES PROP:", roles);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedRoleFilter, setSelectedRoleFilter] = useState('');
  const [selectedPropertyFilter, setSelectedPropertyFilter] = useState('');
  const [currentPage, setCurrentPage] = useState(1);
  const [selectedUser, setSelectedUser] = useState(null);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [modalMode, setModalMode] = useState('create'); // 'create' | 'edit'

  // Delete Confirmation Modal States
  const [isDeleteModalOpen, setIsDeleteModalOpen] = useState(false);
  const [userToDelete, setUserToDelete] = useState(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const handleOpenCreate = () => {
    setSelectedUser(null);
    setModalMode('create');
    setIsModalOpen(true);
  };

  const handleOpenEdit = (user) => {
    setSelectedUser(user);
    setModalMode('edit');
    setIsModalOpen(true);
  };

  const handleOpenDelete = (user) => {
    setUserToDelete(user);
    setIsDeleteModalOpen(true);
  };

  const confirmDelete = () => {
    if (userToDelete) {
      // 1. Wrap the router.delete request in a native Promise
      const deletePromise = new Promise((resolve, reject) => {
        router.delete(route('users.destroy', userToDelete.id), {
          onStart: () => setIsDeleting(true),
          onSuccess: () => {
            setIsDeleteModalOpen(false);
            setUserToDelete(null);
            // Resolve with data that can be used in success message
            setTimeout(() => resolve({ name: userToDelete.username }), 500);
          },
          onError: (errors) => {
            reject(errors);
          },
          onFinish: () => setIsDeleting(false),
        });
      });

      // 2. Pass the promise into Sonner's toast.promise
      toast.promise(deletePromise, {
        loading: 'Deleting user...',
        success: (data) => `User "${data.name}" successfully deleted.`,
        error: 'Failed to delete user.',
      });
    }
  };

  const filteredUsers = users.filter(user => {
    const fullName = `${user.fname} ${user.lname}`.toLowerCase();
    const matchesSearch = 
      fullName.includes(searchQuery.toLowerCase()) ||
      user.username?.toLowerCase().includes(searchQuery.toLowerCase()) ||
      user.email?.toLowerCase().includes(searchQuery.toLowerCase());

    const matchesRole = selectedRoleFilter 
      ? String(user.role_id) === String(selectedRoleFilter) 
      : true;

    const matchesProperty = selectedPropertyFilter 
      ? String(user.property_id) === String(selectedPropertyFilter) 
      : true;

    return matchesSearch && matchesRole && matchesProperty;
  });

  // Reset to page 1 when filters, search, or user count changes
  useEffect(() => {
    setCurrentPage(1);
  }, [searchQuery, selectedRoleFilter, selectedPropertyFilter, users.length]);

  const totalPages = Math.max(1, Math.ceil(filteredUsers.length / PAGE_SIZE));
  const safePage = Math.min(currentPage, totalPages);
  const startIndex = (safePage - 1) * PAGE_SIZE;
  const paginatedUsers = filteredUsers.slice(startIndex, startIndex + PAGE_SIZE);

  const getPageNumbers = () => {
    const pages = [];
    for (let i = 1; i <= totalPages; i++) {
      pages.push(i);
    }
    return pages;
  };

  return (
    <AuthenticatedLayout pageTitle={["Settings", "User Management", "System Accounts"]}>
      <Head title="User Directory" />
      <div className="p-6 space-y-6 bg-slate-50 min-h-screen">
        
        {/* Header Section */}
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
          <div>
            <h1 className="text-xl font-bold text-slate-800 flex items-center gap-2">
              <UsersIcon className="w-6 h-6 text-indigo-600" />
              System User Directory
            </h1>
            <p className="text-sm text-slate-500">
              Manage user credentials, assign property scopes, and configure system authorization roles.
            </p>
          </div>
          <Can permission="Manage Users">
          <button 
            onClick={handleOpenCreate}
            className="inline-flex items-center justify-center gap-2 px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white font-medium text-sm rounded-lg shadow-sm transition"
          >
            <UserPlus className="w-4 h-4" />
            Add New User
          </button>
          </Can>
        </div>

        {/* Search & Filters */}
        <div className="bg-white rounded-xl border border-slate-200 p-4 flex flex-col md:flex-row gap-3 justify-between items-center shadow-sm">
          <div className="relative w-full md:w-80">
            <Search className="w-4 h-4 absolute left-3 top-3 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search Name, Username, or Email..."
              className="w-full pl-9 pr-4 py-2 text-sm border border-slate-200 rounded-lg outline-none focus:border-indigo-600 focus:ring-2 focus:ring-indigo-500/20"
            />
          </div>
          
          <div className="flex items-center gap-2 w-full md:w-auto">
            <select 
              value={selectedRoleFilter}
              onChange={(e) => setSelectedRoleFilter(e.target.value)}
              className="px-3 py-2 text-sm border border-slate-200 rounded-lg text-slate-600 bg-white outline-none focus:border-indigo-600 w-full md:w-48"
            >
              <option value="">All Roles</option>
              {roles.map(r => <option key={r.id} value={r.id}>{r.name}</option>)}
            </select>

            <select 
              value={selectedPropertyFilter}
              onChange={(e) => setSelectedPropertyFilter(e.target.value)}
              className="px-3 py-2 text-sm border border-slate-200 rounded-lg text-slate-600 bg-white outline-none focus:border-indigo-600 w-full md:w-56"
            >
              <option value="">All Properties / Branches</option>
              {properties.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </div>
        </div>

        {/* Users Table */}
        <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-sm">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-100 text-slate-600 uppercase text-xs font-semibold tracking-wider border-b border-slate-200">
                <tr>
                  <th className="py-3.5 px-4">User Details</th>
                  <th className="py-3.5 px-4">Role & Authorization</th>
                  <th className="py-3.5 px-4">Primary Property</th>
                  <th className="py-3.5 px-4">Status</th>
                  <th className="py-3.5 px-4">Created Date</th>
                  <th className="py-3.5 px-4">Last Login</th>
                  <th className="py-3.5 px-4">IP</th>
                  <th className="py-3.5 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-slate-700">
                {paginatedUsers.length > 0 ? (
                  paginatedUsers.map((user) => {
                    const userStatusValue = user.user_status !== undefined ? user.user_status : user.status;
                    const isActive = String(userStatusValue ?? '').trim().toLowerCase() === 'active';
                    const roleLabel = user.role_name || 'Staff';
                    const roleStyle = getRoleBadgeStyle(roleLabel);

                    return (
                      <tr key={user.id} className="hover:bg-slate-50/80 transition">
                        <td className="py-3.5 px-4">
                          <div className="font-semibold text-slate-900">{user.fname} {user.lname}</div>
                          <div className="text-xs text-slate-400 flex items-center gap-2 mt-0.5">
                            <span className="font-mono text-indigo-600">@{user.username}</span>
                            <span>•</span>
                            <span>{user.email}</span>
                          </div>
                        </td>
                        <td className="py-3.5 px-4">
                          <span
                            className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md text-xs font-semibold border ${roleStyle.badge}`}
                          >
                            <Shield className={`w-3 h-3 ${roleStyle.icon}`} />
                            {roleLabel}
                          </span>
                        </td>
                        <td className="py-3.5 px-4">
                          <div className="font-medium text-slate-800 flex items-center gap-1.5">
                            <Building2 className="w-3.5 h-3.5 text-slate-400" />
                            {user.property_name || 'Central Office'}
                          </div>
                        </td>
                        <td className="py-3.5 px-4">
                          <span className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold border ${
                            isActive 
                              ? 'bg-emerald-50 text-emerald-700 border-emerald-200' 
                              : 'bg-rose-50 text-rose-700 border-rose-200'
                          }`}>
                            {isActive ? <CheckCircle2 className="w-3 h-3" /> : <XCircle className="w-3 h-3" />}
                            {user.user_status || (isActive ? 'Active' : 'Inactive')}
                          </span>
                        </td>
                        <td className="py-3.5 px-4 text-xs text-slate-400">
                          {user.created_at ? new Date(user.created_at).toLocaleDateString() : 'N/A'}
                        </td>
                        <td className="py-3.5 px-4 text-xs text-slate-400">
                          {user.last_login_at ? new Date(user.last_login_at).toLocaleDateString() : 'N/A'}
                        </td>
                        <td className="py-3.5 px-4 text-xs text-slate-400">
                          {user.last_login_ip}
                        </td>
                        <td className="py-3.5 px-4 text-right space-x-1">
                          <Can permission="Manage Users">
                            <button 
                              onClick={() => handleOpenEdit(user)}
                              title="Edit User Details" 
                              className="p-1.5 text-slate-400 hover:text-indigo-600 hover:bg-slate-100 rounded-md transition"
                            >
                              <Edit3 className="w-4 h-4" />
                            </button>
                           </Can>
                          <Can permission="Manage Users"> 
                            <button 
                              onClick={() => handleOpenDelete(user)}
                              title="Delete Account" 
                              className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-md transition"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                            </Can>
                        </td>
                      </tr>
                    );
                  })
                ) : (
                  <tr>
                    <td colSpan="8" className="py-8 text-center text-slate-400 text-sm">
                      No user accounts found matching criteria.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          {/* Pagination Footer */}
          {filteredUsers.length > 0 && (
            <div className="px-4 py-3 bg-slate-50 border-t border-slate-200 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 text-xs text-slate-600">
              <div>
                Showing <span className="font-semibold text-slate-800">{startIndex + 1}</span> to{' '}
                <span className="font-semibold text-slate-800">
                  {Math.min(startIndex + PAGE_SIZE, filteredUsers.length)}
                </span>{' '}
                of <span className="font-semibold text-slate-800">{filteredUsers.length}</span> users
              </div>

              <div className="flex items-center gap-1">
                <button
                  type="button"
                  disabled={safePage <= 1}
                  onClick={() => setCurrentPage((prev) => Math.max(1, prev - 1))}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-700 font-medium hover:bg-slate-100 disabled:opacity-40 disabled:pointer-events-none transition"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                  Prev
                </button>

                {getPageNumbers().map((page) => (
                  <button
                    key={page}
                    type="button"
                    onClick={() => setCurrentPage(page)}
                    className={`min-w-[32px] px-2.5 py-1.5 rounded-lg border text-xs font-semibold transition ${
                      page === safePage
                        ? 'border-indigo-600 bg-indigo-600 text-white'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    {page}
                  </button>
                ))}

                <button
                  type="button"
                  disabled={safePage >= totalPages}
                  onClick={() => setCurrentPage((prev) => Math.min(totalPages, prev + 1))}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-700 font-medium hover:bg-slate-100 disabled:opacity-40 disabled:pointer-events-none transition"
                >
                  Next
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Modal Component */}
        <UserModal 
          isOpen={isModalOpen}
          onClose={() => setIsModalOpen(false)}
          mode={modalMode}
          user={selectedUser}
          roles={roles}
          properties={properties}
          statuses={statuses}
          onSuccessCreate={() => toast.success('User successfully created.')}
          onSuccessUpdate={() => toast.success('User successfully updated.')}
        />

        {/* Custom Delete Confirmation Modal */}
        {isDeleteModalOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 backdrop-blur-sm p-4">
            <div className="bg-white rounded-xl shadow-xl border border-slate-200 w-full max-w-md overflow-hidden animate-in fade-in zoom-in-95 duration-150">
              <div className="p-6 text-center space-y-4">
                <div className="w-12 h-12 rounded-full bg-rose-50 text-rose-600 flex items-center justify-center mx-auto">
                  <AlertTriangle className="w-6 h-6" />
                </div>
                <div>
                  <h3 className="text-lg font-bold text-slate-900">Delete Role</h3>
                  <p className="text-sm text-slate-500 mt-1">
                    Are you sure you want to remove <span className="font-semibold text-slate-700">"{userToDelete?.username}"</span>? This action cannot be undone.
                  </p>
                </div>
                <div className="flex justify-center gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setIsDeleteModalOpen(false)}
                    className="px-4 py-2 text-sm font-medium text-slate-600 hover:bg-slate-100 rounded-lg transition"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={isDeleting}
                    onClick={confirmDelete}
                    className="px-4 py-2 text-sm font-medium text-white bg-rose-600 hover:bg-rose-700 rounded-lg shadow-sm transition disabled:opacity-50"
                  >
                    {isDeleting ? 'Deleting...' : 'Yes, Delete'}
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}
        
      </div>
    </AuthenticatedLayout>
  );
}